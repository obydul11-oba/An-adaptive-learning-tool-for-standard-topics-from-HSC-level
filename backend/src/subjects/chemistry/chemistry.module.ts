import {
  ComplexityRubricConfig,
  KnowledgeExtractor,
  PromptStage,
  QuestionTypeSpec,
  SubjectModule,
  SubjectVerifier,
} from "../base.contract.js";
import { loadChemistryConfig } from "./chemistry.balancer.js";
import { chemistryReactionExtractor } from "./chemistry.extractors.js";
import { chemistryVerifiers } from "./chemistry.verifiers.js";

const chemConfig = loadChemistryConfig();

export const chemistryModule: SubjectModule = {
  code: "chemistry",
  nameBn: "রসায়ন",
  nameEn: "Chemistry",

  extractionHints() {
    return {
      unitDictionary: {
        "মোল": "mol",
        "মোল/লিটার": "mol/L",
        "গ্রাম": "g",
        "লিটার": "L",
        "কেলভিন": "K",
        "অ্যাটমোস্ফিয়ার": "atm",
      },
      symbolPatterns: ["->", "⇌", "H2O", "H2SO4", "PV = nRT", "pH = -log[H+]"],
    };
  },

  knowledgeExtractors(): KnowledgeExtractor[] {
    return [chemistryReactionExtractor];
  },

  complexityRubric(): ComplexityRubricConfig {
    return {
      weights: {
        F1: 0.15,
        F2: 0.1,
        F3: 0.15,
        F4: 0.15,
        F5: 0.15,
        F6: 0.15,
        F7: 0.05,
        F8: 0.1,
      },
      thresholds: [0.35, 0.65],
      llmAnchorExamples: {
        abstraction: [
          "1: পদার্থের অবস্থা, সাধারণ সংকেত ও নামকরণ",
          "3: মোল ধারণা, রাসায়নিক বন্ধন, অম্ল-ক্ষার সাম্যাবস্থা",
          "5: কোয়ান্টাম সংখ্যা, হাইব্রিডাইজেশন, তড়িৎ রাসায়নিক কোষ বিভব",
        ],
        reasoning: [
          "1: সংকেত বা যোজনী স্মরণ",
          "3: সমীকরণ সমতাকরণ ও মোল/ঘনমাত্রা নির্ণয়",
          "5: লিমিটিং বিক্রিয়ক, উৎপাদ পূর্বাভাস ও শর্ত বিশ্লেষণ",
        ],
      },
    };
  },

  questionTypes(): QuestionTypeSpec[] {
    return [
      { code: "MCQ", labelBn: "বহুনির্বাচনি (MCQ)", needsComputation: false, blindSolve: true, defaultShare: 0.25 },
      { code: "SHORT", labelBn: "সংক্ষিপ্ত প্রশ্ন", needsComputation: false, blindSolve: false, defaultShare: 0.1 },
      { code: "DEFINITION", labelBn: "সংজ্ঞা", needsComputation: false, blindSolve: false, defaultShare: 0.1 },
      { code: "CONCEPTUAL", labelBn: "অনুধাবনমূলক", needsComputation: false, blindSolve: false, defaultShare: 0.1 },
      { code: "REACTION", labelBn: "রাসায়নিক বিক্রিয়া", needsComputation: false, blindSolve: false, defaultShare: 0.15 },
      { code: "EQUATION_BALANCING", labelBn: "সমীকরণ সমতাকরণ", needsComputation: false, blindSolve: false, defaultShare: 0.1 },
      { code: "STOICHIOMETRY", labelBn: "স্টয়কিওমেট্রি/মোল গণনা", needsComputation: true, blindSolve: true, defaultShare: 0.1 },
      { code: "CQ", labelBn: "সৃজনশীল প্রশ্ন (CQ)", needsComputation: false, blindSolve: false, defaultShare: 0.1 },
    ];
  },

  constants() {
    return {
      ...chemConfig.constants,
      atomicMasses: chemConfig.atomicMasses,
    };
  },

  promptOverlay(stage: PromptStage): string {
    switch (stage) {
      case "understand":
        return "Extract chemical reactions accurately with reactants, products, reaction conditions (catalyst, temperature, pressure), state symbols if printed, and named laws/formulas.";
      case "generate":
        return "Display balanced chemical equations using \\ce{...} in LaTeX fields, write ionic charges with ^ (e.g. Fe^2+, SO4^2-), state reaction conditions only if present in textbook text, and use NCTB rounded atomic masses.";
      default:
        return "";
    }
  },

  deterministicVerifiers(): SubjectVerifier[] {
    return chemistryVerifiers;
  },
};
