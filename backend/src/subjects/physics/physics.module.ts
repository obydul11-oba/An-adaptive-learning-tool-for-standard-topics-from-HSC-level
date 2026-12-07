import {
  ComplexityRubricConfig,
  KnowledgeExtractor,
  PromptStage,
  QuestionTypeSpec,
  SubjectModule,
  SubjectVerifier,
} from "../base.contract.js";
import { physicsFormulaExtractor } from "./physics.extractors.js";
import {
  loadPhysicsConstants,
  physicsConstantsVerifier,
  physicsNumericVerifier,
  physicsPlausibilityVerifier,
  physicsProseMatchVerifier,
} from "./physics.verifiers.js";

const physicsConfig = loadPhysicsConstants();

export const physicsModule: SubjectModule = {
  code: "physics",
  nameBn: "পদার্থবিজ্ঞান",
  nameEn: "Physics",

  extractionHints() {
    return {
      unitDictionary: physicsConfig.unitAliases,
      symbolPatterns: ["v = u + at", "F = ma", "E_k = 1/2 mv^2", "s = ut + 1/2 at^2"],
    };
  },

  knowledgeExtractors(): KnowledgeExtractor[] {
    return [physicsFormulaExtractor];
  },

  complexityRubric(): ComplexityRubricConfig {
    return {
      weights: {
        F1: 0.15,
        F2: 0.15,
        F3: 0.15,
        F4: 0.15,
        F5: 0.15,
        F6: 0.15,
        F7: 0.05,
        F8: 0.05,
      },
      thresholds: [0.35, 0.65],
      llmAnchorExamples: {
        abstraction: [
          "1: দৈর্ঘ্য, ভর, সময় পরিমাপ",
          "3: ভেক্টর উপাংশ, নিউটনের সূত্র, কাজ-শক্তি",
          "5: তড়িৎ ও চৌম্বক ক্ষেত্র, কোয়ান্টাম ধারণা, আপেক্ষিকতা",
        ],
        reasoning: [
          "1: সরাসরি সংজ্ঞা বা একক স্মরণ",
          "3: দুটি সূত্র বা ধারণা সম্পর্কিত করে ব্যাখ্যা/অঙ্ক",
          "5: বহু-ধাপ বিশ্লেষণ, শর্ত যাচাই ও সমীকরণ প্রতিপাদন",
        ],
      },
    };
  },

  questionTypes(): QuestionTypeSpec[] {
    return [
      { code: "MCQ", labelBn: "বহুনির্বাচনি (MCQ)", needsComputation: false, blindSolve: true, defaultShare: 0.25 },
      { code: "SHORT", labelBn: "সংক্ষিপ্ত প্রশ্ন", needsComputation: false, blindSolve: false, defaultShare: 0.15 },
      { code: "DEFINITION", labelBn: "সংজ্ঞা", needsComputation: false, blindSolve: false, defaultShare: 0.1 },
      { code: "CONCEPTUAL", labelBn: "অনুধাবনমূলক", needsComputation: false, blindSolve: false, defaultShare: 0.15 },
      { code: "NUMERICAL", labelBn: "গাণিতিক সমস্যা", needsComputation: true, blindSolve: true, defaultShare: 0.2 },
      { code: "FORMULA_APPLICATION", labelBn: "সূত্র প্রয়োগ", needsComputation: true, blindSolve: true, defaultShare: 0.05 },
      { code: "CQ", labelBn: "সৃজনশীল প্রশ্ন (CQ)", needsComputation: false, blindSolve: false, defaultShare: 0.1 },
    ];
  },

  constants() {
    return physicsConfig.constants;
  },

  promptOverlay(stage: PromptStage): string {
    switch (stage) {
      case "understand":
        return "Pay careful attention to physical laws, vector/scalar distinctions, SI units, derived formulas with variable meanings, and worked numerical examples.";
      case "generate":
        return "For numerical Physics questions, follow the 7-part Bengali solution format (প্রদত্ত রাশি, নির্ণেয় রাশি, সূত্র, মান বসানো, হিসাব, এককসহ চূড়ান্ত উত্তর, সংক্ষিপ্ত ব্যাখ্যা) and use NCTB standard constants (e.g. g = 9.8 m/s²).";
      default:
        return "";
    }
  },

  deterministicVerifiers(): SubjectVerifier[] {
    return [
      physicsNumericVerifier,
      physicsProseMatchVerifier,
      physicsConstantsVerifier,
      physicsPlausibilityVerifier,
    ];
  },
};
