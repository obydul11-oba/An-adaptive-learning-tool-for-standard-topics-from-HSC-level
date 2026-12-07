import { IKnowledgeItem } from "../models/knowledgeItem.model.js";
import { KnowledgeType } from "../schemas/enums.js";
import { GeneratedItem } from "../schemas/question.schema.js";
import { CheckResult } from "../schemas/verification.schema.js";

export type PromptStage =
  | "understand"
  | "prioritize"
  | "generate"
  | "repair"
  | "judge"
  | "blind_solve";

export interface QuestionTypeSpec {
  code: string;
  labelBn: string;
  needsComputation: boolean;
  blindSolve: boolean;
  defaultShare: number;
}

export interface ComplexityRubricConfig {
  weights: Record<string, number>; // F1..F8
  thresholds: [number, number]; // e.g. [0.35, 0.65]
  llmAnchorExamples: Record<string, string[]>;
}

export interface TopicVerificationContext {
  documentId: string;
  topicId: string;
  topicTitleBn: string;
  pageStart: number;
  pageEnd: number;
  usablePdfIndices: Set<number>;
  formulaRiskPages: Set<number>;
  topicPages: Array<{
    pdfIndex: number;
    printedLabel: string | null;
    textDisplay: string;
    textSearch: string;
  }>;
  knowledgeItems: IKnowledgeItem[];
  constants: Record<string, unknown>;
}

export interface SubjectVerifier {
  readonly name: string;
  readonly severity: "HARD" | "SOFT";
  run(item: GeneratedItem, ctx: TopicVerificationContext): CheckResult;
}

export interface KnowledgeCandidate {
  itemType: KnowledgeType;
  titleBn: string;
  contentBn: string;
  latex: string | null;
  printedPage: string;
}

export interface KnowledgeExtractor {
  readonly itemType: KnowledgeType;
  extract(pageText: string, printedPage: string): KnowledgeCandidate[];
}

export interface SubjectModule {
  readonly code: string;
  readonly nameBn: string;
  readonly nameEn: string;
  extractionHints(): {
    unitDictionary: Record<string, string>;
    symbolPatterns: string[];
  };
  knowledgeExtractors?(): KnowledgeExtractor[];
  complexityRubric(): ComplexityRubricConfig;
  questionTypes(): QuestionTypeSpec[];
  constants(): Record<string, unknown>;
  promptOverlay(stage: PromptStage): string;
  deterministicVerifiers(): SubjectVerifier[];
}
