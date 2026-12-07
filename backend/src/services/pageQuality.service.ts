import { PageClass, PageQuality } from "../schemas/enums.js";
import { computeFormulaRisk } from "./pdfExtraction.service.js";

export interface QualitySignalInput {
  pageClass: PageClass;
  text: string;
  ocrConfidence?: number | null;
  lowConfidenceWordShare?: number | null; // share of words with confidence < 60
  textLayerText?: string | null; // present for TEXT_SUSPECT agreement check
}

export interface QualityAssessment {
  qualityScore: number;
  quality: PageQuality;
  formulaRisk: boolean;
  signals: {
    ocrScore: number;
    unicodeSanity: number;
    structuralSanity: number;
    agreementScore: number | null;
  };
}

function charBigramSet(text: string): Set<string> {
  const clean = text.replace(/\s+/g, " ").trim();
  const set = new Set<string>();
  for (let i = 0; i < clean.length - 1; i++) {
    set.add(clean.slice(i, i + 2));
  }
  return set;
}

export function jaccardBigrams(a: string, b: string): number {
  const sa = charBigramSet(a);
  const sb = charBigramSet(b);
  if (sa.size === 0 && sb.size === 0) return 1;
  if (sa.size === 0 || sb.size === 0) return 0;

  let intersection = 0;
  for (const bg of sa) {
    if (sb.has(bg)) intersection++;
  }
  const union = sa.size + sb.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export class PageQualityService {
  scoreToLabel(score: number): PageQuality {
    if (score >= 0.85) return "GOOD";
    if (score >= 0.65) return "FAIR";
    if (score >= 0.4) return "POOR";
    return "UNREADABLE";
  }

  evaluate(input: QualitySignalInput): QualityAssessment {
    const { pageClass, text, ocrConfidence, lowConfidenceWordShare, textLayerText } = input;

    if (pageClass === "BLANK") {
      return {
        qualityScore: 1,
        quality: "GOOD",
        formulaRisk: false,
        signals: {
          ocrScore: 1,
          unicodeSanity: 1,
          structuralSanity: 1,
          agreementScore: null,
        },
      };
    }

    const trimmed = text.trim();
    if (!trimmed) {
      return {
        qualityScore: 0,
        quality: "UNREADABLE",
        formulaRisk: false,
        signals: {
          ocrScore: 0,
          unicodeSanity: 0,
          structuralSanity: 0,
          agreementScore: null,
        },
      };
    }

    // 1. Unicode sanity
    const replacementCount = (trimmed.match(/\uFFFD/g) ?? []).length;
    const unknownMarkerCount = (trimmed.match(/\[\?\]/g) ?? []).length;
    const letters = Array.from(trimmed).filter((c) => /\p{L}/u.test(c));
    const validScriptLetters = letters.filter((c) => /[\u0980-\u09FFa-zA-Z]/.test(c));
    const scriptRatio = letters.length > 0 ? validScriptLetters.length / letters.length : 0;

    let unicodeSanity = scriptRatio;
    unicodeSanity -= Math.min(0.6, replacementCount * 0.15);
    unicodeSanity -= Math.min(0.6, unknownMarkerCount * 0.08);
    unicodeSanity = Math.max(0, Math.min(1, unicodeSanity));

    // 2. Structural sanity: penalize absurdly long unspaced tokens or too little content
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    const absurdTokens = tokens.filter((t) => t.length > 45).length;
    const tokenPenalty = tokens.length > 0 ? Math.min(0.5, (absurdTokens / tokens.length) * 3) : 0.5;
    const lengthBonus = Math.min(1, tokens.length / 15);
    const structuralSanity = Math.max(0, Math.min(1, lengthBonus * (1 - tokenPenalty)));

    // 3. OCR confidence signal (for OCR pages)
    let ocrScore = 1;
    if (ocrConfidence !== null && ocrConfidence !== undefined) {
      const normConf = Math.max(0, Math.min(1, ocrConfidence / 100));
      const lowSharePenalty = (lowConfidenceWordShare ?? 0) * 0.35;
      ocrScore = Math.max(0, Math.min(1, normConf - lowSharePenalty));
    }

    // 4. Agreement score (when comparing suspect text layer vs OCR)
    let agreementScore: number | null = null;
    if (pageClass === "TEXT_SUSPECT" && textLayerText && textLayerText.trim().length > 20) {
      agreementScore = jaccardBigrams(textLayerText, trimmed);
    }

    // Weighted combination
    let qualityScore: number;
    if (ocrConfidence !== null && ocrConfidence !== undefined) {
      qualityScore = 0.45 * ocrScore + 0.35 * unicodeSanity + 0.2 * structuralSanity;
    } else {
      qualityScore = 0.6 * unicodeSanity + 0.4 * structuralSanity;
    }

    qualityScore = Number(Math.max(0, Math.min(1, qualityScore)).toFixed(4));
    const quality = this.scoreToLabel(qualityScore);
    const formulaRisk = computeFormulaRisk(trimmed);

    return {
      qualityScore,
      quality,
      formulaRisk,
      signals: {
        ocrScore: Number(ocrScore.toFixed(4)),
        unicodeSanity: Number(unicodeSanity.toFixed(4)),
        structuralSanity: Number(structuralSanity.toFixed(4)),
        agreementScore: agreementScore !== null ? Number(agreementScore.toFixed(4)) : null,
      },
    };
  }
}

export const pageQualityService = new PageQualityService();
