import {
  ComplexityRubricConfig,
  PromptStage,
  QuestionTypeSpec,
  SubjectModule,
  SubjectVerifier,
} from "../base.contract.js";

/**
 * Template for adding a new NCTB HSC subject (e.g. Biology, Higher Math, Accounting, Finance).
 * Procedure (PDF §22.4):
 * 1. Copy this folder to src/subjects/<subject_code>/
 * 2. Implement extractionHints, complexityRubric, questionTypes, constants, and deterministicVerifiers.
 * 3. Register the module in src/subjects/registry.ts.
 * 4. Seed the subject row in MongoDB via scripts/seedSubjects.ts.
 */
export const templateSubjectModule: SubjectModule = {
  code: "template_subject",
  nameBn: "নমুনা বিষয়",
  nameEn: "Template Subject",

  extractionHints() {
    return {
      unitDictionary: {},
      symbolPatterns: [],
    };
  },

  complexityRubric(): ComplexityRubricConfig {
    return {
      weights: { F1: 0.15, F2: 0.15, F3: 0.15, F4: 0.15, F5: 0.15, F6: 0.15, F7: 0.05, F8: 0.05 },
      thresholds: [0.35, 0.65],
      llmAnchorExamples: {
        abstraction: ["1: Concrete", "3: Moderate", "5: Abstract"],
        reasoning: ["1: Recall", "3: Apply", "5: Analyze"],
      },
    };
  },

  questionTypes(): QuestionTypeSpec[] {
    return [
      { code: "MCQ", labelBn: "বহুনির্বাচনি (MCQ)", needsComputation: false, blindSolve: true, defaultShare: 0.3 },
      { code: "SHORT", labelBn: "সংক্ষিপ্ত প্রশ্ন", needsComputation: false, blindSolve: false, defaultShare: 0.2 },
      { code: "CONCEPTUAL", labelBn: "অনুধাবনমূলক", needsComputation: false, blindSolve: false, defaultShare: 0.25 },
      { code: "CQ", labelBn: "সৃজনশীল প্রশ্ন (CQ)", needsComputation: false, blindSolve: false, defaultShare: 0.25 },
    ];
  },

  constants() {
    return {};
  },

  promptOverlay(_stage: PromptStage): string {
    return "";
  },

  deterministicVerifiers(): SubjectVerifier[] {
    return [];
  },
};
