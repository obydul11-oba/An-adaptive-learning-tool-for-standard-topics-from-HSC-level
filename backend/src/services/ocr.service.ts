import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";
import { createWorker } from "tesseract.js";
import { logger } from "../core/logger.js";
import { ExtractionMethod } from "../schemas/enums.js";
import { pageQualityService, QualityAssessment } from "./pageQuality.service.js";
import { textNormalizerService } from "./textNormalizer.service.js";

const execFileAsync = promisify(execFile);

export interface OcrResult {
  text: string;
  confidence: number; // 0..100
  lowConfidenceWordShare: number; // share of words with conf < 60
}

export interface OcrEngine {
  readonly name: string;
  recognize(imagePng: Buffer, options?: { psm?: number; lang?: string }): Promise<OcrResult>;
}

export interface VisionOcrFallback {
  transcribePage(imagePng: Buffer): Promise<{ text: string }>;
  transcribeFormula(imagePng: Buffer): Promise<{ latex: string; confidence: "HIGH" | "LOW" }>;
}

async function hasSystemTesseract(): Promise<boolean> {
  try {
    await execFileAsync("which", ["tesseract"]);
    return true;
  } catch {
    return false;
  }
}

function parseTesseractTsv(tsv: string): OcrResult {
  const lines = tsv.split(/\r?\n/);
  const grouped = new Map<string, string[]>();
  const confs: number[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i]?.split("\t");
    if (!cols || cols.length < 12) continue;

    const text = (cols[11] ?? "").trim();
    const conf = Number(cols[10]);
    if (!text) continue;

    const key = `${cols[2]}-${cols[3]}-${cols[4]}`;
    const arr = grouped.get(key) ?? [];
    arr.push(text);
    grouped.set(key, arr);

    if (!Number.isNaN(conf) && conf >= 0) {
      confs.push(conf);
    }
  }

  const reconstructed = Array.from(grouped.values())
    .map((ws) => ws.join(" "))
    .join("\n");

  const meanConf = confs.length > 0 ? confs.reduce((a, b) => a + b, 0) / confs.length : 0;
  const lowCount = confs.filter((c) => c < 60).length;
  const lowShare = confs.length > 0 ? lowCount / confs.length : 1;

  return {
    text: reconstructed,
    confidence: Number(meanConf.toFixed(2)),
    lowConfidenceWordShare: Number(lowShare.toFixed(4)),
  };
}

export class TesseractCliOcrEngine implements OcrEngine {
  readonly name = "tesseract-cli";

  recognize(
    imagePng: Buffer,
    options: { psm?: number; lang?: string } = {}
  ): Promise<OcrResult> {
    const psm = options.psm ?? 3;
    const lang = options.lang ?? "ben+eng";

    return new Promise((resolve, reject) => {
      const child = spawn(
        "tesseract",
        ["stdin", "stdout", "-l", lang, "--oem", "1", "--psm", String(psm), "tsv"],
        { stdio: ["pipe", "pipe", "pipe"] }
      );

      const out: Buffer[] = [];
      const err: Buffer[] = [];
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("Tesseract OCR timed out"));
      }, 30000);

      child.stdout.on("data", (c: Buffer) => out.push(c));
      child.stderr.on("data", (c: Buffer) => err.push(c));
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code !== 0) {
          reject(new Error(`Tesseract exited ${code}: ${Buffer.concat(err).toString("utf8")}`));
          return;
        }
        resolve(parseTesseractTsv(Buffer.concat(out).toString("utf8")));
      });

      child.stdin.write(imagePng);
      child.stdin.end();
    });
  }
}

export class TesseractJsOcrEngine implements OcrEngine {
  readonly name = "tesseract-js";

  async recognize(
    imagePng: Buffer,
    options: { psm?: number; lang?: string } = {}
  ): Promise<OcrResult> {
    const lang = options.lang ?? "ben+eng";
    const worker = await createWorker(lang);
    try {
      if (options.psm !== undefined) {
        await worker.setParameters({ tessedit_pageseg_mode: String(options.psm) as never });
      }
      const { data } = await worker.recognize(imagePng);
      const confidence = Number((data.confidence ?? 0).toFixed(2));
      return {
        text: data.text ?? "",
        confidence,
        lowConfidenceWordShare: confidence < 60 ? 0.5 : 0.1,
      };
    } finally {
      await worker.terminate();
    }
  }
}

export class OcrService {
  private cachedEngine: OcrEngine | null = null;
  private visionFallback: VisionOcrFallback | null = null;

  constructor(engine?: OcrEngine, visionFallback?: VisionOcrFallback) {
    if (engine) this.cachedEngine = engine;
    if (visionFallback) this.visionFallback = visionFallback;
  }

  setVisionFallback(fallback: VisionOcrFallback): void {
    this.visionFallback = fallback;
  }

  async getEngine(): Promise<OcrEngine> {
    if (this.cachedEngine) return this.cachedEngine;
    const cliAvailable = await hasSystemTesseract();
    this.cachedEngine = cliAvailable ? new TesseractCliOcrEngine() : new TesseractJsOcrEngine();
    logger.info({ engine: this.cachedEngine.name }, "Selected OCR engine");
    return this.cachedEngine;
  }

  /**
   * Preprocesses a rendered page image with Sharp (grayscale -> median denoise -> threshold).
   */
  async preprocessForOcr(
    pagePng: Buffer,
    options: { threshold?: number } = {}
  ): Promise<Buffer> {
    let pipeline = sharp(pagePng).grayscale().normalize().median(3);
    if (options.threshold !== undefined) {
      pipeline = pipeline.threshold(options.threshold);
    } else {
      pipeline = pipeline.threshold(165);
    }
    return pipeline.png().toBuffer();
  }

  /**
   * Runs primary OCR and executes the fallback chain (alt PSM/threshold, 400 DPI, Vision-LLM)
   * when quality falls below the POOR/UNREADABLE gate.
   */
  async ocrWithFallback(params: {
    renderAtDpi: (dpi: number) => Buffer;
    pageClass: "SCANNED" | "TEXT_SUSPECT" | "MIXED";
    textLayerText?: string | null;
  }): Promise<{
    rawText: string;
    method: ExtractionMethod;
    ocrConfidence: number | null;
    assessment: QualityAssessment;
    primaryPng: Buffer;
  }> {
    const engine = await this.getEngine();
    const primaryPng = params.renderAtDpi(300);
    const prep1 = await this.preprocessForOcr(primaryPng, { threshold: 165 });
    const res1 = await engine.recognize(prep1, { psm: 3 });

    let bestText = textNormalizerService.normalizeDisplay(res1.text, { fromOcr: true });
    let bestMethod: ExtractionMethod = "OCR";
    let bestConf: number | null = res1.confidence;
    let bestAssessment = pageQualityService.evaluate({
      pageClass: params.pageClass,
      text: bestText,
      ocrConfidence: res1.confidence,
      lowConfidenceWordShare: res1.lowConfidenceWordShare,
      textLayerText: params.textLayerText,
    });

    if (bestAssessment.quality === "GOOD" || bestAssessment.quality === "FAIR") {
      return {
        rawText: bestText,
        method: bestMethod,
        ocrConfidence: bestConf,
        assessment: bestAssessment,
        primaryPng,
      };
    }

    // Fallback 1: 400 DPI + PSM 6 + alternate binarization threshold
    const hiResPng = params.renderAtDpi(400);
    const prep2 = await this.preprocessForOcr(hiResPng, { threshold: 140 });
    const res2 = await engine.recognize(prep2, { psm: 6 });
    const text2 = textNormalizerService.normalizeDisplay(res2.text, { fromOcr: true });
    const assess2 = pageQualityService.evaluate({
      pageClass: params.pageClass,
      text: text2,
      ocrConfidence: res2.confidence,
      lowConfidenceWordShare: res2.lowConfidenceWordShare,
      textLayerText: params.textLayerText,
    });

    if (assess2.qualityScore > bestAssessment.qualityScore) {
      bestText = text2;
      bestConf = res2.confidence;
      bestAssessment = assess2;
    }

    if (bestAssessment.quality === "GOOD" || bestAssessment.quality === "FAIR") {
      return {
        rawText: bestText,
        method: bestMethod,
        ocrConfidence: bestConf,
        assessment: bestAssessment,
        primaryPng,
      };
    }

    // Fallback 2: Strict Vision-LLM transcription (if wired)
    if (this.visionFallback) {
      const visionRes = await this.visionFallback.transcribePage(primaryPng);
      const vText = textNormalizerService.normalizeDisplay(visionRes.text, { fromOcr: false });
      const vAssess = pageQualityService.evaluate({
        pageClass: params.pageClass,
        text: vText,
        ocrConfidence: null,
        textLayerText: params.textLayerText,
      });

      if (vAssess.qualityScore > bestAssessment.qualityScore) {
        bestText = vText;
        bestMethod = "VISION_FALLBACK";
        bestConf = null;
        bestAssessment = vAssess;
      }
    }

    return {
      rawText: bestText,
      method: bestMethod,
      ocrConfidence: bestConf,
      assessment: bestAssessment,
      primaryPng,
    };
  }

  async transcribeFormulaCrop(cropPng: Buffer, rawText: string): Promise<{
    latex: string | null;
    confidence: "HIGH" | "LOW";
  }> {
    if (!this.visionFallback) {
      return { latex: null, confidence: "LOW" };
    }
    try {
      const res = await this.visionFallback.transcribeFormula(cropPng);
      return res;
    } catch (err) {
      logger.warn({ err, rawText }, "Formula vision transcription failed; marking LOW");
      return { latex: null, confidence: "LOW" };
    }
  }
}

export const ocrService = new OcrService();
