import { z } from "zod";

export const JOB_STATUSES = [
  "UPLOADED",
  "QUEUED",
  "PROCESSING",
  "ANALYZING",
  "GENERATING_QUESTIONS",
  "VERIFYING",
  "COMPLETED",
  "PARTIALLY_COMPLETED",
  "FAILED",
  "NEEDS_REVIEW",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const ACTIVE_JOB_STATUSES: readonly JobStatus[] = [
  "PROCESSING",
  "ANALYZING",
  "GENERATING_QUESTIONS",
  "VERIFYING",
];

export const TERMINAL_JOB_STATUSES: readonly JobStatus[] = [
  "COMPLETED",
  "PARTIALLY_COMPLETED",
  "FAILED",
  "NEEDS_REVIEW",
];

export const PAGE_CLASSES = ["TEXT_OK", "TEXT_SUSPECT", "SCANNED", "MIXED", "BLANK"] as const;
export type PageClass = (typeof PAGE_CLASSES)[number];

export const PAGE_QUALITIES = ["GOOD", "FAIR", "POOR", "UNREADABLE"] as const;
export type PageQuality = (typeof PAGE_QUALITIES)[number];

export const EXTRACTION_METHODS = ["TEXT_LAYER", "OCR", "VISION_FALLBACK"] as const;
export type ExtractionMethod = (typeof EXTRACTION_METHODS)[number];

export const TOPIC_STAGES = [
  "PENDING",
  "GENERATING",
  "VERIFYING",
  "READY",
  "PARTIAL",
  "NEEDS_REVIEW",
  "FAILED",
] as const;
export type TopicStage = (typeof TOPIC_STAGES)[number];

export const KNOWLEDGE_TYPES = [
  "DEFINITION",
  "LAW",
  "PRINCIPLE",
  "FORMULA",
  "REACTION",
  "EXAMPLE",
  "TABLE",
  "FIGURE",
  "TERM",
] as const;
export type KnowledgeType = (typeof KNOWLEDGE_TYPES)[number];

export const CHUNK_TYPES = [
  "DEFINITION",
  "LAW",
  "FORMULA",
  "EXAMPLE",
  "TABLE",
  "REACTION",
  "PARAGRAPH",
] as const;
export type ChunkType = (typeof CHUNK_TYPES)[number];

export const QUESTION_STATUSES = [
  "DRAFT",
  "VERIFIED",
  "NEEDS_REVIEW",
  "REJECTED",
  "SUPERSEDED",
] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

export const VERIFIER_TYPES = ["DETERMINISTIC", "LLM", "HUMAN"] as const;
export type VerifierType = (typeof VERIFIER_TYPES)[number];

export const USER_ROLES = ["STUDENT", "ADMIN"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const PRACTICE_TIERS = ["CORE", "STANDARD", "ADVANCED"] as const;
export type PracticeTier = (typeof PRACTICE_TIERS)[number];

export const QTYPES = [
  "MCQ",
  "SHORT",
  "DEFINITION",
  "CONCEPTUAL",
  "EXPLANATION",
  "CQ",
  "NUMERICAL",
  "FORMULA_APPLICATION",
  "APPLICATION",
  "ANALYTICAL",
  "REACTION",
  "EQUATION_BALANCING",
  "STOICHIOMETRY",
  "FORMULA_NAMING",
] as const;
export type QType = (typeof QTYPES)[number];

export const SELF_ASSESSMENTS = ["GOT_IT", "PARTLY", "MISSED"] as const;
export type SelfAssessment = (typeof SELF_ASSESSMENTS)[number];

export const RunConfigSchema = z.object({
  levelDistribution: z
    .object({
      1: z.number().min(0).max(1),
      2: z.number().min(0).max(1),
      3: z.number().min(0).max(1),
    })
    .default({ 1: 0.5, 2: 0.35, 3: 0.15 }),
  questionsPerTopic: z.number().int().positive().nullable().default(null),
  minUsablePageRatio: z.number().min(0).max(1).default(0.7),
  maxRepairAttempts: z.number().int().min(0).max(5).default(2),
  maxCostUsd: z.number().positive().default(5.0),
  models: z.record(z.string()).default({}),
});

export type RunConfig = z.infer<typeof RunConfigSchema>;
