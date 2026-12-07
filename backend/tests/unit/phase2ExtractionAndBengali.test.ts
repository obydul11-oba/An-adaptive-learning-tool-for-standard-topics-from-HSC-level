import { describe, expect, it } from "vitest";
import { OcrEngine, OcrService, VisionOcrFallback } from "../../src/services/ocr.service.js";
import { computeOcrMetrics } from "../../src/services/ocrEval.service.js";
import { pageQualityService } from "../../src/services/pageQuality.service.js";
import { classifyPageMetrics } from "../../src/services/pdfExtraction.service.js";
import {
  asciiDigitsToBn,
  bnDigitsToAscii,
  repairPreBaseVowels,
  textNormalizerService,
} from "../../src/services/textNormalizer.service.js";

describe("Phase 2: Bengali normalizer, CER metrics, triage, quality gate, and OCR fallback", () => {
  it("normalizes Bengali digits, preserves ZWJ/ZWNJ in display, strips them in search, and shields scientific spans", () => {
    expect(bnDigitsToAscii("পৃষ্ঠা ১২৩ ও মান ৯.৮")).toBe("পৃষ্ঠা 123 ও মান 9.8");
    expect(asciiDigitsToBn("Page 42, g = 9.8")).toBe("Page ৪২, g = ৯.৮");

    const raw =
      "র\u200D্যাবের পরীক্ষায় H₂SO₄ এর ঘনমাত্রা 9.8 m/s² পাওয়া\nগেল।\nপরবর্তী   বাক্যে\nবিস্তারিত|";
    const display = textNormalizerService.normalizeDisplay(raw, { fromOcr: true });
    expect(display).toContain("\u200D");
    expect(display).toContain("H₂SO₄");
    expect(display).toContain("9.8 m/s²");
    expect(display).toContain("পাওয়া গেল।");
    expect(display).toContain("বিস্তারিত।");

    const search = textNormalizerService.normalizeSearch("অধ্যায় ১২: র\u200D্যাব ও Physics!");
    expect(search).toBe("অধ্যায় 12 র্যাব ও physics");
  });

  it("repairs visual-order pre-base vowels and extracts bilingual terms", () => {
    expect(repairPreBaseVowels("িকছু েকন ৈতরি")).toBe("কিছু কেন তৈরি");

    const terms = textNormalizerService.extractBilingualTerms(
      "বেগের পরিবর্তনের হারকে ত্বরণ (acceleration) এবং বল (force) বলা হয়।"
    );
    expect(terms).toEqual([
      { termBn: "ত্বরণ", termEn: "acceleration" },
      { termBn: "বল", termEn: "force" },
    ]);
  });

  it("computes NFC-normalized CER and WER accurately", () => {
    const exact = computeOcrMetrics("নিউটনের গতির দ্বিতীয় সূত্র", "নিউটনের গতির দ্বিতীয় সূত্র");
    expect(exact.cer).toBe(0);
    expect(exact.wer).toBe(0);

    const noisy = computeOcrMetrics("abcd", "abxd");
    expect(noisy.cer).toBe(0.25);
    expect(noisy.wer).toBe(1);
  });

  it("triages TEXT_OK, TEXT_SUSPECT (legacy font & replacement char), MIXED, SCANNED, and BLANK pages", () => {
    const ok = classifyPageMetrics({
      rawText: "নিউটনের গতির দ্বিতীয় সূত্র অনুযায়ী বস্তুর ভরবেগের পরিবর্তনের হার প্রযুক্ত বলের সমানুপাতিক।",
      fontNames: ["NotoSansBengali-Regular"],
      imgRatio: 0.05,
      vectorRatio: 0,
    });
    expect(ok.pageClass).toBe("TEXT_OK");

    const legacy = classifyPageMetrics({
      rawText: "wbDU‡bi MwZi wØZxq m~Î Abyhvqx e¯‘i fi‡e‡Mi cwieZ©‡bi nvi cÖhy³ e‡ji mgvbycvwZK|",
      fontNames: ["SutonnyMJ"],
      imgRatio: 0,
      vectorRatio: 0,
    });
    expect(legacy.pageClass).toBe("TEXT_SUSPECT");
    expect(legacy.flags.legacyFont).toBe(true);

    const mixed = classifyPageMetrics({
      rawText: "চিত্রে প্রদর্শিত ভেক্টর লব্ধি নির্ণয়ের জ্যামিতিক পদ্ধতি এখানে বিস্তারিতভাবে ব্যাখ্যা করা হয়েছে।",
      fontNames: ["Kalpurush"],
      imgRatio: 0.42,
      vectorRatio: 0,
    });
    expect(mixed.pageClass).toBe("MIXED");

    const scanned = classifyPageMetrics({
      rawText: "",
      fontNames: [],
      imgRatio: 0.92,
      vectorRatio: 0,
    });
    expect(scanned.pageClass).toBe("SCANNED");

    const blank = classifyPageMetrics({
      rawText: "",
      fontNames: [],
      imgRatio: 0,
      vectorRatio: 0,
      hasInk: false,
    });
    expect(blank.pageClass).toBe("BLANK");
  });

  it("executes OCR fallback chain from 300 DPI -> 400 DPI -> Vision fallback when quality is low", async () => {
    let callCount = 0;
    const mockEngine: OcrEngine = {
      name: "mock-ocr",
      async recognize(_png, opts) {
        callCount++;
        if (opts?.psm === 3) {
          return { text: "??? \uFFFD", confidence: 20, lowConfidenceWordShare: 0.9 };
        }
        return { text: "??? [?] bad", confidence: 30, lowConfidenceWordShare: 0.8 };
      },
    };

    const mockVision: VisionOcrFallback = {
      async transcribePage() {
        return {
          text: "পদার্থবিজ্ঞান অধ্যায় ১: ভেক্টর ও স্কেলার রাশির পার্থক্য এবং গাণিতিক উদাহরণসহ বিস্তারিত আলোচনা।",
        };
      },
      async transcribeFormula() {
        return { latex: "F = m a", confidence: "HIGH" };
      },
    };

    const svc = new OcrService(mockEngine, mockVision);
    const dummyPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC",
      "base64"
    );

    const out = await svc.ocrWithFallback({
      renderAtDpi: () => dummyPng,
      pageClass: "SCANNED",
    });

    expect(callCount).toBe(2); // 300 DPI + 400 DPI fallback before Vision fallback
    expect(out.method).toBe("VISION_FALLBACK");
    expect(out.assessment.quality).toBe("GOOD");
    expect(out.rawText).toContain("ভেক্টর");

    const poorCheck = pageQualityService.evaluate({
      pageClass: "SCANNED",
      text: "[?] [?] [?]",
      ocrConfidence: 25,
      lowConfidenceWordShare: 0.9,
    });
    expect(poorCheck.quality).toBe("UNREADABLE");
  });
});
