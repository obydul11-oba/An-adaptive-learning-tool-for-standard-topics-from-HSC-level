import * as mupdf from "mupdf";
import sharp from "sharp";
import {
  IExtractedTable,
  IFigureCrop,
  IFormulaCrop,
  IHeadingCandidate,
  IPageFlags,
} from "../models/documentPage.model.js";
import { PageClass } from "../schemas/enums.js";
import { textNormalizerService } from "./textNormalizer.service.js";

export type BBox = [number, number, number, number];

export interface ExtractedLine {
  text: string;
  bbox: BBox;
  fontSize: number;
  isBold: boolean;
  fontNames: string[];
  hasSubOrSuper: boolean;
}

export interface RawPageExtraction {
  pdfIndex: number;
  width: number;
  height: number;
  rawText: string;
  lines: ExtractedLine[];
  imageBoxes: BBox[];
  vectorBoxes: BBox[];
  fontNames: string[];
  flags: IPageFlags;
  pageClass: PageClass;
}

const BENGALI_CHAR_RE = /[\u0980-\u09FF]/g;
const BENGALI_LETTER_RE = /[\u0980-\u09FF]/;
const LEGACY_FONT_RE = /(MJ|Bijoy|Sutonny|Sulekha|Moina|Bangla)/i;
const CONSONANT_RUN_RE = /[\u0995-\u09B9]{100,}/;
const MATH_SYMBOL_RE = /[=±×÷√∫∑∂∇ΔθλμπωαβγΩ°→⇌≤≥≠≈∞^]/g;
const EQUATION_NUM_RE = /(?:\([০-৯0-9]+(?:\.[০-৯0-9]+)*\)|\[[০-৯0-9]+\])\s*$/;
const FIGURE_CAPTION_RE = /^(?:চিত্র|ছবি|Fig\.?|Figure)\s*[০-৯0-9.:-]*/i;
const HEADING_NUMBER_RE =
  /^(?:[০-৯]+(?:\.[০-৯]+)*\.?\s+\S|\d+(?:\.\d+)+\s+\S|(?:অধ্যায়|অনুশীলনী|উদাহরণ|সারসংক্ষেপ)\b)/;

function rectArea(bbox: BBox): number {
  return Math.max(0, bbox[2] - bbox[0]) * Math.max(0, bbox[3] - bbox[1]);
}

function isUnicodeLetter(ch: string): boolean {
  return /\p{L}/u.test(ch);
}

export function classifyPageMetrics(params: {
  rawText: string;
  fontNames: string[];
  imgRatio: number;
  vectorRatio: number;
  hasInk?: boolean;
}): {
  pageClass: PageClass;
  flags: Omit<IPageFlags, "formulaRisk" | "tablePresent">;
} {
  const { rawText, fontNames, imgRatio, vectorRatio, hasInk } = params;
  const letters = Array.from(rawText).filter(isUnicodeLetter);
  const n = letters.length;
  const oddCount = letters.filter((c) => !BENGALI_LETTER_RE.test(c) && c.charCodeAt(0) > 127).length;
  const oddRatio = n > 0 ? oddCount / n : 0;

  const legacyFont = fontNames.some((fn) => LEGACY_FONT_RE.test(fn));
  const replacementChar = rawText.includes("\uFFFD");
  const consonantRun = CONSONANT_RUN_RE.test(rawText);
  const hasVectorGraphics = vectorRatio > 0.05;

  let pageClass: PageClass;
  if (n < 20) {
    if (imgRatio > 0.45 || vectorRatio > 0.2 || hasInk) {
      pageClass = "SCANNED";
    } else {
      pageClass = "BLANK";
    }
  } else if (legacyFont || replacementChar || oddRatio > 0.2 || consonantRun) {
    pageClass = "TEXT_SUSPECT";
  } else if (imgRatio > 0.3 || vectorRatio > 0.25) {
    pageClass = "MIXED";
  } else {
    pageClass = "TEXT_OK";
  }

  return {
    pageClass,
    flags: {
      hasVectorGraphics,
      legacyFont,
      replacementChar,
      oddRatio: Number(oddRatio.toFixed(4)),
      imgRatio: Number(imgRatio.toFixed(4)),
    },
  };
}

export function computeFormulaRisk(text: string): boolean {
  const mathHits = text.match(MATH_SYMBOL_RE)?.length ?? 0;
  const nonWsLen = text.replace(/\s+/g, "").length;
  if (nonWsLen === 0) return false;
  return mathHits >= 5 || mathHits / nonWsLen > 0.04;
}

export class PdfExtractionService {
  openDocument(buffer: Buffer): mupdf.Document {
    return mupdf.Document.openDocument(buffer, "application/pdf");
  }

  renderPagePng(doc: mupdf.Document, pdfIndex: number, dpi = 300): Buffer {
    const page = doc.loadPage(pdfIndex);
    const scale = dpi / 72;
    const pixmap = page.toPixmap(
      mupdf.Matrix.scale(scale, scale),
      mupdf.ColorSpace.DeviceRGB,
      false,
      true
    );
    return Buffer.from(pixmap.asPNG());
  }

  async hasSignificantInk(pngBuffer: Buffer): Promise<boolean> {
    const { data } = await sharp(pngBuffer)
      .grayscale()
      .resize(150, 200, { fit: "inside" })
      .raw()
      .toBuffer({ resolveWithObject: true });

    let darkPixels = 0;
    for (let i = 0; i < data.length; i++) {
      if ((data[i] ?? 255) < 220) darkPixels++;
    }
    return data.length > 0 && darkPixels / data.length > 0.01;
  }

  async extractRawPage(doc: mupdf.Document, pdfIndex: number): Promise<RawPageExtraction> {
    const page = doc.loadPage(pdfIndex);
    const bounds = page.getBounds();
    const width = Math.max(1, bounds[2] - bounds[0]);
    const height = Math.max(1, bounds[3] - bounds[1]);
    const pageArea = width * height;

    const lines: ExtractedLine[] = [];
    const imageBoxes: BBox[] = [];
    const vectorBoxes: BBox[] = [];
    const allFontNames = new Set<string>();

    let currentLineChars: string[] = [];
    let currentLineBBox: BBox = [0, 0, 0, 0];
    let currentLineSizes: number[] = [];
    let currentLineFonts = new Set<string>();
    let currentLineBold = false;
    let currentLineOriginsY: number[] = [];

    const st = page.toStructuredText("preserve-whitespace");
    st.walk({
      onImageBlock(bbox) {
        const box: BBox = [bbox[0], bbox[1], bbox[2], bbox[3]];
        if (rectArea(box) > 100) imageBoxes.push(box);
      },
      onVector(bbox) {
        const w = bbox[2] - bbox[0];
        const h = bbox[3] - bbox[1];
        // Ignore thin borders/rules; capture meaningful vector graphics/diagrams
        if (w > 12 && h > 12) {
          vectorBoxes.push([bbox[0], bbox[1], bbox[2], bbox[3]]);
        }
      },
      beginLine(bbox) {
        currentLineChars = [];
        currentLineBBox = [bbox[0], bbox[1], bbox[2], bbox[3]];
        currentLineSizes = [];
        currentLineFonts = new Set();
        currentLineBold = false;
        currentLineOriginsY = [];
      },
      onChar(c, origin, font, size) {
        currentLineChars.push(c);
        currentLineSizes.push(size);
        currentLineOriginsY.push(origin[1]);
        const fontName = font.getName();
        if (fontName) {
          currentLineFonts.add(fontName);
          allFontNames.add(fontName);
        }
        if (font.isBold()) {
          currentLineBold = true;
        }
      },
      endLine() {
        const txt = currentLineChars.join("").trim();
        if (!txt) return;
        const maxSize = currentLineSizes.length > 0 ? Math.max(...currentLineSizes) : 11;
        const minSize = currentLineSizes.length > 0 ? Math.min(...currentLineSizes) : maxSize;
        const yRange =
          currentLineOriginsY.length > 0
            ? Math.max(...currentLineOriginsY) - Math.min(...currentLineOriginsY)
            : 0;
        const hasSubOrSuper = maxSize > 0 && minSize / maxSize < 0.78 && yRange > maxSize * 0.15;

        lines.push({
          text: txt,
          bbox: currentLineBBox,
          fontSize: Number(maxSize.toFixed(2)),
          isBold: currentLineBold,
          fontNames: Array.from(currentLineFonts),
          hasSubOrSuper,
        });
      },
    });

    const rawText = lines.map((l) => l.text).join("\n");
    const imgArea = Math.min(
      pageArea,
      imageBoxes.reduce((sum, b) => sum + rectArea(b), 0)
    );
    const vectorArea = Math.min(
      pageArea,
      vectorBoxes.reduce((sum, b) => sum + rectArea(b), 0)
    );

    const imgRatio = pageArea > 0 ? imgArea / pageArea : 0;
    const vectorRatio = pageArea > 0 ? vectorArea / pageArea : 0;

    let hasInk: boolean | undefined;
    const letterCount = Array.from(rawText).filter(isUnicodeLetter).length;
    if (letterCount < 20 && imgRatio <= 0.45 && vectorRatio <= 0.2) {
      const thumb = this.renderPagePng(doc, pdfIndex, 72);
      hasInk = await this.hasSignificantInk(thumb);
    }

    const { pageClass, flags } = classifyPageMetrics({
      rawText,
      fontNames: Array.from(allFontNames),
      imgRatio,
      vectorRatio,
      hasInk,
    });

    return {
      pdfIndex,
      width,
      height,
      rawText,
      lines,
      imageBoxes,
      vectorBoxes,
      fontNames: Array.from(allFontNames),
      flags: {
        ...flags,
        formulaRisk: computeFormulaRisk(rawText),
        tablePresent: false,
      },
      pageClass,
    };
  }

  /**
   * Sorts lines in natural reading order, clustering two-column layouts when detected.
   */
  sortLinesReadingOrder(lines: ExtractedLine[], pageWidth: number): ExtractedLine[] {
    if (lines.length === 0) return [];
    const midX = pageWidth / 2;
    const leftLines = lines.filter((l) => l.bbox[2] <= midX + 12);
    const rightLines = lines.filter((l) => l.bbox[0] >= midX - 12);
    const spanningLines = lines.filter(
      (l) => l.bbox[0] < midX - 12 && l.bbox[2] > midX + 12
    );

    const isTwoColumn =
      leftLines.length >= 3 &&
      rightLines.length >= 3 &&
      spanningLines.length <= Math.max(2, Math.floor(lines.length * 0.2));

    const sortByY = (arr: ExtractedLine[]) =>
      [...arr].sort((a, b) => Math.round(a.bbox[1] / 4) - Math.round(b.bbox[1] / 4) || a.bbox[0] - b.bbox[0]);

    if (!isTwoColumn) {
      return sortByY(lines);
    }

    return [...sortByY(spanningLines), ...sortByY(leftLines), ...sortByY(rightLines)];
  }

  /**
   * Detects printed page labels and running headers/footers repeated on >= 30% of pages.
   */
  detectHeadersFootersAndLabels(pages: RawPageExtraction[]): {
    printedLabels: Map<number, string | null>;
    repeatedNoise: Set<string>;
  } {
    const printedLabels = new Map<number, string | null>();
    const candidateFreq = new Map<string, number>();

    for (const page of pages) {
      const topCutoff = page.height * 0.12;
      const bottomCutoff = page.height * 0.88;
      let label: string | null = null;

      const seenOnPage = new Set<string>();
      for (const line of page.lines) {
        const isEdge = line.bbox[1] <= topCutoff || line.bbox[3] >= bottomCutoff;
        if (!isEdge) continue;

        const clean = textNormalizerService.normalizeDisplay(line.text, { rejoinLines: false });
        // Standalone page number in Bengali or ASCII digits
        const pageNumMatch = clean.match(/^(?:পৃষ্ঠা\s*)?([০-৯]{1,4}|\d{1,4})$/);
        if (pageNumMatch && !label) {
          label = pageNumMatch[1]!;
          seenOnPage.add(clean);
          continue;
        }

        // Normalize digits out so running headers like "পদার্থবিজ্ঞান - ১২" match across pages
        const template = clean.replace(/[০-৯0-9]+/g, "#").trim();
        if (template.length >= 3 && template.length <= 120) {
          seenOnPage.add(template);
        }
      }

      for (const item of seenOnPage) {
        candidateFreq.set(item, (candidateFreq.get(item) ?? 0) + 1);
      }
      printedLabels.set(page.pdfIndex, label);
    }

    const threshold = Math.max(2, Math.ceil(pages.length * 0.3));
    const repeatedNoise = new Set<string>();
    for (const [text, count] of candidateFreq.entries()) {
      if (count >= threshold) {
        repeatedNoise.add(text);
      }
    }

    return { printedLabels, repeatedNoise };
  }

  stripHeadersFooters(
    page: RawPageExtraction,
    repeatedNoise: Set<string>
  ): { keptLines: ExtractedLine[]; removed: string[] } {
    const topCutoff = page.height * 0.12;
    const bottomCutoff = page.height * 0.88;
    const keptLines: ExtractedLine[] = [];
    const removed: string[] = [];

    for (const line of page.lines) {
      const isEdge = line.bbox[1] <= topCutoff || line.bbox[3] >= bottomCutoff;
      if (isEdge) {
        const clean = textNormalizerService.normalizeDisplay(line.text, { rejoinLines: false });
        const template = clean.replace(/[০-৯0-9]+/g, "#").trim();
        if (
          /^(?:পৃষ্ঠা\s*)?([০-৯]{1,4}|\d{1,4})$/.test(clean) ||
          repeatedNoise.has(clean) ||
          repeatedNoise.has(template)
        ) {
          removed.push(clean);
          continue;
        }
      }
      keptLines.push(line);
    }

    return { keptLines, removed };
  }

  detectHeadings(lines: ExtractedLine[]): IHeadingCandidate[] {
    if (lines.length === 0) return [];
    const sizes = lines.map((l) => l.fontSize).sort((a, b) => a - b);
    const medianSize = sizes[Math.floor(sizes.length / 2)] ?? 11;

    const headings: IHeadingCandidate[] = [];
    for (const l of lines) {
      const text = textNormalizerService.normalizeDisplay(l.text, { rejoinLines: false });
      if (!text || text.length > 140) continue;

      const biggerFont = l.fontSize >= medianSize * 1.15;
      const matchesPattern = HEADING_NUMBER_RE.test(text);
      const shortBold = l.isBold && text.length <= 80 && !/[।.]$/.test(text);

      if (biggerFont || matchesPattern || shortBold) {
        const level = l.fontSize >= medianSize * 1.35 ? 1 : biggerFont || matchesPattern ? 2 : 3;
        headings.push({
          text,
          level,
          fontSize: l.fontSize,
          isBold: l.isBold,
        });
      }
    }
    return headings;
  }

  detectDisplayFormulaRegions(lines: ExtractedLine[], pageWidth: number): Array<{ bbox: BBox; rawText: string }> {
    const regions: Array<{ bbox: BBox; rawText: string }> = [];
    for (const l of lines) {
      const text = l.text.trim();
      if (!text || text.length > 100) continue;
      const centered = l.bbox[0] > pageWidth * 0.14 && l.bbox[2] < pageWidth * 0.88;
      const mathHits = text.match(MATH_SYMBOL_RE)?.length ?? 0;
      const hasEqNum = EQUATION_NUM_RE.test(text);
      const hasSubSuper = l.hasSubOrSuper && mathHits >= 1;

      if ((centered && (mathHits >= 2 || hasEqNum)) || (hasEqNum && mathHits >= 1) || (centered && hasSubSuper)) {
        regions.push({ bbox: l.bbox, rawText: text });
      }
    }
    return regions;
  }

  detectTablesFromLines(lines: ExtractedLine[]): IExtractedTable[] {
    // Detect consecutive lines split into multiple x-separated cells via large internal gaps
    const candidateRows: string[][] = [];
    const tables: IExtractedTable[] = [];

    const flushTable = () => {
      if (candidateRows.length >= 2) {
        const maxCols = Math.max(...candidateRows.map((r) => r.length));
        if (maxCols >= 2) {
          tables.push({
            rows: [...candidateRows],
            rowCount: candidateRows.length,
            colCount: maxCols,
          });
        }
      }
      candidateRows.length = 0;
    };

    for (const l of lines) {
      const cells = l.text
        .split(/\s{3,}|\t+/)
        .map((c) => c.trim())
        .filter(Boolean);
      if (cells.length >= 2) {
        candidateRows.push(cells);
      } else {
        flushTable();
      }
    }
    flushTable();
    return tables;
  }

  detectFigureRegions(page: RawPageExtraction): Array<{ bbox: BBox; captionBn: string | null }> {
    // Merge large imageBoxes and non-overlapping large vectorBoxes
    const rawBoxes = [
      ...page.imageBoxes,
      ...page.vectorBoxes.filter((b) => b[2] - b[0] > 70 && b[3] - b[1] > 50),
    ].filter((b) => {
      const w = b[2] - b[0];
      const h = b[3] - b[1];
      // Exclude full-page scan background images
      const areaRatio = (w * h) / (page.width * page.height);
      return w > 60 && h > 50 && areaRatio < 0.85;
    });

    const captions = page.lines
      .filter((l) => FIGURE_CAPTION_RE.test(l.text.trim()))
      .map((l) => ({ text: l.text.trim(), bbox: l.bbox }));

    return rawBoxes.slice(0, 10).map((bbox) => {
      let bestCaption: string | null = null;
      let bestDist = Infinity;
      for (const cap of captions) {
        const vertDist = Math.abs(cap.bbox[1] - bbox[3]);
        if (vertDist < 80 && vertDist < bestDist) {
          bestDist = vertDist;
          bestCaption = textNormalizerService.normalizeDisplay(cap.text, { rejoinLines: false });
        }
      }
      return { bbox, captionBn: bestCaption };
    });
  }

  async cropRegionPng(
    pagePng: Buffer,
    pageWidthPt: number,
    pageHeightPt: number,
    bbox: BBox,
    paddingPt = 6
  ): Promise<Buffer | null> {
    const meta = await sharp(pagePng).metadata();
    if (!meta.width || !meta.height) return null;

    const scaleX = meta.width / pageWidthPt;
    const scaleY = meta.height / pageHeightPt;

    const left = Math.max(0, Math.floor((bbox[0] - paddingPt) * scaleX));
    const top = Math.max(0, Math.floor((bbox[1] - paddingPt) * scaleY));
    const right = Math.min(meta.width, Math.ceil((bbox[2] + paddingPt) * scaleX));
    const bottom = Math.min(meta.height, Math.ceil((bbox[3] + paddingPt) * scaleY));
    const width = right - left;
    const height = bottom - top;

    if (width < 8 || height < 8) return null;

    return sharp(pagePng).extract({ left, top, width, height }).png().toBuffer();
  }

  countBengaliChars(text: string): number {
    return text.match(BENGALI_CHAR_RE)?.length ?? 0;
  }
}

export const pdfExtractionService = new PdfExtractionService();

export type { IFigureCrop, IFormulaCrop };
