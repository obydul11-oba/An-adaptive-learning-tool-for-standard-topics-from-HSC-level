import crypto from "node:crypto";
import { Types } from "mongoose";
import { IQualitySummary } from "../models/document.model.js";
import { IFigureCrop, IFormulaCrop, IPageAssets } from "../models/documentPage.model.js";
import { pageRepository } from "../repositories/page.repository.js";
import { ExtractionMethod, PageQuality } from "../schemas/enums.js";
import { ocrService, OcrService } from "./ocr.service.js";
import { pageQualityService } from "./pageQuality.service.js";
import { pdfExtractionService, RawPageExtraction } from "./pdfExtraction.service.js";
import { storageService, StorageService } from "./storage.service.js";
import { textNormalizerService } from "./textNormalizer.service.js";

export const EXTRACTION_VERSION = "v1";

export interface DocumentProcessingOutcome {
  totalPages: number;
  nonBlankPages: number;
  usablePages: number;
  usableRatio: number;
  qualitySummary: IQualitySummary;
  gateStatus: "USABLE" | "PARTIAL" | "NEEDS_REVIEW";
  messageBn: string;
}

export class DocumentProcessingService {
  constructor(
    private readonly storage: StorageService = storageService,
    private readonly ocr: OcrService = ocrService
  ) {}

  async processDocument(params: {
    documentId: string;
    storagePath: string;
    minUsablePageRatio?: number;
  }): Promise<DocumentProcessingOutcome> {
    const minRatio = params.minUsablePageRatio ?? 0.7;
    const pdfBuffer = await this.storage.readBuffer(params.storagePath);
    const doc = pdfExtractionService.openDocument(pdfBuffer);
    const totalPages = doc.countPages();

    // 1. Triage & raw structural extraction across all pages
    const rawPages: RawPageExtraction[] = [];
    for (let i = 0; i < totalPages; i++) {
      rawPages.push(await pdfExtractionService.extractRawPage(doc, i));
    }

    // 2. Cross-page running header/footer & printed label detection
    const { printedLabels, repeatedNoise } =
      pdfExtractionService.detectHeadersFootersAndLabels(rawPages);

    const summary: IQualitySummary = {
      good: 0,
      fair: 0,
      poor: 0,
      unreadable: 0,
      unreadablePages: [],
    };

    let nonBlankPages = 0;
    let usablePages = 0;
    const docObjectId = new Types.ObjectId(params.documentId);

    // 3. Process each page (OCR where needed, crop figures/formulas, normalize, score, persist)
    for (const raw of rawPages) {
      const printedLabel = printedLabels.get(raw.pdfIndex) ?? null;

      if (raw.pageClass === "BLANK") {
        await pageRepository.upsertPage({
          documentId: docObjectId,
          pdfIndex: raw.pdfIndex,
          printedLabel,
          pageClass: "BLANK",
          method: "TEXT_LAYER",
          quality: "GOOD",
          qualityScore: 1,
          ocrConfidence: null,
          textDisplay: "",
          textSearch: "",
          flags: raw.flags,
          assets: {
            pageImagePath: null,
            figureCrops: [],
            formulaCrops: [],
            tables: [],
            headings: [],
            bilingualTerms: [],
            removedHeadersFooters: [],
          },
          contentHash: crypto.createHash("sha256").update("").digest("hex"),
          extractionVersion: EXTRACTION_VERSION,
        });
        continue;
      }

      nonBlankPages++;

      let textDisplay = "";
      let method: ExtractionMethod = "TEXT_LAYER";
      let ocrConfidence: number | null = null;
      let quality: PageQuality = "GOOD";
      let qualityScore = 1;
      let formulaRisk = raw.flags.formulaRisk;
      let pageImagePath: string | null = null;
      const figureCrops: IFigureCrop[] = [];
      const formulaCrops: IFormulaCrop[] = [];

      const { keptLines, removed } = pdfExtractionService.stripHeadersFooters(raw, repeatedNoise);
      const orderedLines = pdfExtractionService.sortLinesReadingOrder(keptLines, raw.width);
      const textLayerRaw = orderedLines.map((l) => l.text).join("\n");
      const textLayerNormalized = textNormalizerService.normalizeDisplay(textLayerRaw, {
        fromOcr: false,
      });

      if (raw.pageClass === "SCANNED" || raw.pageClass === "TEXT_SUSPECT") {
        const ocrOut = await this.ocr.ocrWithFallback({
          renderAtDpi: (dpi) => pdfExtractionService.renderPagePng(doc, raw.pdfIndex, dpi),
          pageClass: raw.pageClass,
          textLayerText: raw.pageClass === "TEXT_SUSPECT" ? textLayerNormalized : null,
        });

        textDisplay = ocrOut.rawText;
        method = ocrOut.method;
        ocrConfidence = ocrOut.ocrConfidence;
        quality = ocrOut.assessment.quality;
        qualityScore = ocrOut.assessment.qualityScore;
        formulaRisk = ocrOut.assessment.formulaRisk || raw.flags.formulaRisk;

        pageImagePath = await this.storage.saveProcessedAsset(
          params.documentId,
          `pages/${raw.pdfIndex}.png`,
          ocrOut.primaryPng
        );
      } else {
        // TEXT_OK or MIXED
        textDisplay = textLayerNormalized;
        const assessment = pageQualityService.evaluate({
          pageClass: raw.pageClass,
          text: textDisplay,
          ocrConfidence: null,
        });
        quality = assessment.quality;
        qualityScore = assessment.qualityScore;
        formulaRisk = assessment.formulaRisk || raw.flags.formulaRisk;

        // Render page PNG only if figures or display formulas need cropping
        const detectedFigs = pdfExtractionService.detectFigureRegions(raw);
        const detectedFormulas = pdfExtractionService.detectDisplayFormulaRegions(
          orderedLines,
          raw.width
        );

        if (detectedFigs.length > 0 || detectedFormulas.length > 0) {
          const pagePng = pdfExtractionService.renderPagePng(doc, raw.pdfIndex, 200);
          pageImagePath = await this.storage.saveProcessedAsset(
            params.documentId,
            `pages/${raw.pdfIndex}.png`,
            pagePng
          );

          for (let fi = 0; fi < detectedFigs.length; fi++) {
            const fig = detectedFigs[fi]!;
            const crop = await pdfExtractionService.cropRegionPng(
              pagePng,
              raw.width,
              raw.height,
              fig.bbox
            );
            if (crop) {
              const figPath = await this.storage.saveProcessedAsset(
                params.documentId,
                `figures/${raw.pdfIndex}_${fi}.png`,
                crop
              );
              figureCrops.push({
                path: figPath,
                bbox: fig.bbox,
                captionBn: fig.captionBn,
              });
            }
          }

          for (let eqi = 0; eqi < detectedFormulas.length; eqi++) {
            const eq = detectedFormulas[eqi]!;
            const crop = await pdfExtractionService.cropRegionPng(
              pagePng,
              raw.width,
              raw.height,
              eq.bbox
            );
            if (crop) {
              const eqPath = await this.storage.saveProcessedAsset(
                params.documentId,
                `formulas/${raw.pdfIndex}_${eqi}.png`,
                crop
              );
              const transcribed = await this.ocr.transcribeFormulaCrop(crop, eq.rawText);
              formulaCrops.push({
                path: eqPath,
                bbox: eq.bbox,
                rawText: eq.rawText,
                latex: transcribed.latex,
                confidence: transcribed.confidence,
              });
            }
          }
        }
      }

      const textSearch = textNormalizerService.normalizeSearch(textDisplay);
      const headings = pdfExtractionService.detectHeadings(orderedLines);
      const tables = pdfExtractionService.detectTablesFromLines(orderedLines);
      const bilingualTerms = textNormalizerService.extractBilingualTerms(textDisplay);
      const contentHash = crypto.createHash("sha256").update(textDisplay).digest("hex");

      const assets: IPageAssets = {
        pageImagePath,
        figureCrops,
        formulaCrops,
        tables,
        headings,
        bilingualTerms,
        removedHeadersFooters: removed,
      };

      await pageRepository.upsertPage({
        documentId: docObjectId,
        pdfIndex: raw.pdfIndex,
        printedLabel,
        pageClass: raw.pageClass,
        method,
        quality,
        qualityScore,
        ocrConfidence,
        textDisplay,
        textSearch,
        flags: {
          ...raw.flags,
          formulaRisk,
          tablePresent: tables.length > 0,
        },
        assets,
        contentHash,
        extractionVersion: EXTRACTION_VERSION,
      });

      if (quality === "GOOD") {
        summary.good++;
        usablePages++;
      } else if (quality === "FAIR") {
        summary.fair++;
        usablePages++;
      } else if (quality === "POOR") {
        summary.poor++;
        summary.unreadablePages.push(printedLabel ?? String(raw.pdfIndex + 1));
      } else {
        summary.unreadable++;
        summary.unreadablePages.push(printedLabel ?? String(raw.pdfIndex + 1));
      }
    }

    const usableRatio = nonBlankPages > 0 ? Number((usablePages / nonBlankPages).toFixed(4)) : 0;

    let gateStatus: DocumentProcessingOutcome["gateStatus"] = "USABLE";
    let messageBn = "সব পৃষ্ঠা সফলভাবে পড়া হয়েছে।";

    if (usablePages === 0 || usableRatio < 0.4) {
      gateStatus = "NEEDS_REVIEW";
      messageBn =
        "অধিকাংশ পৃষ্ঠা স্পষ্টভাবে পড়া যায়নি। অনুগ্রহ করে আরও পরিষ্কার একটি PDF আপলোড করুন।";
    } else if (usableRatio < minRatio || summary.unreadablePages.length > 0) {
      gateStatus = "PARTIAL";
      messageBn = `${summary.unreadablePages.length}টি পৃষ্ঠা স্পষ্টভাবে পড়া যায়নি (${summary.unreadablePages.join(", ")}); বাকি অংশ প্রক্রিয়াকরণ করা হয়েছে।`;
    }

    return {
      totalPages,
      nonBlankPages,
      usablePages,
      usableRatio,
      qualitySummary: summary,
      gateStatus,
      messageBn,
    };
  }
}

export const documentProcessingService = new DocumentProcessingService();
