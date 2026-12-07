import { z } from "zod";
import { VERIFIER_TYPES } from "./enums.js";

export const VERIFICATION_DECISIONS = [
  "APPROVED",
  "REPAIR",
  "REGENERATE",
  "NEEDS_REVIEW",
  "REJECTED",
] as const;
export type VerificationDecision = (typeof VERIFICATION_DECISIONS)[number];

export const CheckResultSchema = z.object({
  stage: z.string(), // V0..V9
  checkName: z.string(),
  verifierType: z.enum(VERIFIER_TYPES),
  passed: z.boolean(),
  severity: z.enum(["HARD", "SOFT"]),
  score: z.number().nullable().optional().default(null),
  details: z.record(z.unknown()).default({}),
  model: z.string().nullable().optional().default(null),
});

export const JudgeReportSchema = z.object({
  supported: z.boolean(),
  supportingQuote: z.string().nullable().optional().default(null),
  answerMatchesQuestion: z.boolean(),
  scientificCorrectness: z.boolean(),
  scientificIssues: z.array(z.string()).default([]),
  unsupportedClaims: z.array(z.string()).default([]),
  levelFit: z.boolean(),
  suggestedLevel: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullable().optional(),
  bengaliQualityScore: z.number().min(1).max(5),
  bengaliIssues: z.array(z.string()).default([]),
  ambiguous: z.boolean(),
  reason: z.string().default(""),
});

export const BlindSolveSchema = z.object({
  finalAnswerNormalized: z.string().min(1),
  numericValue: z.number().finite().nullable().optional().default(null),
  unit: z.string().nullable().optional().default(null),
  selectedOptionIndex: z.number().int().min(0).max(3).nullable().optional().default(null),
  briefReasoning: z.string().default(""),
});

export const SolutionRepairSchema = z.object({
  action: z.enum(["REPAIRED", "REGENERATE"]),
  reason: z.string().optional().default(""),
  shortAnswerBn: z.string().optional(),
  finalAnswer: z.string().nullable().optional(),
  explanationBn: z.string().nullable().optional(),
  formulasUsed: z.array(z.string()).optional(),
  steps: z
    .array(
      z.object({
        titleBn: z.string(),
        bodyBn: z.string(),
        latex: z.string().nullable().optional(),
      })
    )
    .optional(),
});

export type CheckResult = z.infer<typeof CheckResultSchema>;
export type JudgeReport = z.infer<typeof JudgeReportSchema>;
export type BlindSolveResult = z.infer<typeof BlindSolveSchema>;
export type SolutionRepairResult = z.infer<typeof SolutionRepairSchema>;
