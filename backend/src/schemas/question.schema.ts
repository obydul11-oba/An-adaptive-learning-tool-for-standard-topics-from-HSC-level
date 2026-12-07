import { z } from "zod";
import { QTYPES } from "./enums.js";

export const SourceRefSchema = z.object({
  printedPages: z.array(z.string().min(1)).min(1),
  pdfIndices: z.array(z.number().int().min(0)).default([]),
  supportingQuote: z.string().nullable().optional().default(null),
});

export const VariableSchema = z.object({
  symbol: z.string().min(1).max(30),
  value: z.number().finite(),
  unit: z.string().min(1).max(40),
  labelBn: z.string().min(1),
});

export const ComputationSchema = z.object({
  given: z.array(VariableSchema),
  targetSymbol: z.string().min(1).max(30),
  targetUnit: z.string().min(1).max(40),
  expression: z.string().min(1).max(250),
  expectedValue: z.number().finite(),
  significantFigures: z.number().int().min(1).max(10).nullable().optional().default(null),
});

export const EquationSpecSchema = z.object({
  reactants: z.array(z.string().min(1)).min(1),
  products: z.array(z.string().min(1)).min(1),
  claimedCoefficients: z.array(z.number().int().positive()).min(2),
  conditions: z.string().nullable().optional().default(null),
  isIonic: z.boolean().optional().default(false),
});

export const SolutionStepSchema = z.object({
  titleBn: z.string().min(1),
  bodyBn: z.string().min(1),
  latex: z.string().nullable().optional().default(null),
});

export const SolutionDraftSchema = z.object({
  shortAnswerBn: z.string().min(1),
  steps: z.array(SolutionStepSchema).default([]),
  finalAnswer: z.string().nullable().optional().default(null),
  explanationBn: z.string().nullable().optional().default(null),
  formulasUsed: z.array(z.string()).default([]),
  textbookReference: SourceRefSchema,
});

export const CQPartSchema = z.object({
  label: z.enum(["ক", "খ", "গ", "ঘ"]),
  textBn: z.string().min(1),
  marks: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  solution: SolutionDraftSchema,
  computation: ComputationSchema.nullable().optional().default(null),
});

export const GeneratedItemSchema = z
  .object({
    qtype: z.enum(QTYPES),
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    subtopicKey: z.string().nullable().optional().default(null),
    questionBn: z.string().min(1),
    optionsBn: z.array(z.string().min(1)).nullable().optional().default(null),
    correctOption: z.number().int().min(0).max(3).nullable().optional().default(null),
    cqParts: z.array(CQPartSchema).nullable().optional().default(null),
    solution: SolutionDraftSchema.nullable().optional().default(null),
    computation: ComputationSchema.nullable().optional().default(null),
    equation: EquationSpecSchema.nullable().optional().default(null),
    source: SourceRefSchema,
    marks: z.number().int().positive().nullable().optional().default(null),
  })
  .superRefine((item, ctx) => {
    if (item.qtype === "MCQ") {
      if (!item.optionsBn || item.optionsBn.length !== 4 || item.correctOption === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "MCQ items require exactly 4 optionsBn and a correctOption (0-3)",
        });
      }
    }

    if (item.qtype === "CQ") {
      if (!item.cqParts || item.cqParts.length !== 4) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "CQ items require exactly 4 cqParts (ক, খ, গ, ঘ)",
        });
      }
    } else if (!item.solution) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Non-CQ items require a solution object",
      });
    }

    if (
      (item.qtype === "NUMERICAL" ||
        item.qtype === "FORMULA_APPLICATION" ||
        item.qtype === "STOICHIOMETRY") &&
      !item.computation
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${item.qtype} items require a computation block`,
      });
    }
  });

export const GenerationBatchSchema = z.object({
  items: z.array(GeneratedItemSchema),
  skippedReasons: z.array(z.string()).optional().default([]),
});

export type SourceRef = z.infer<typeof SourceRefSchema>;
export type Variable = z.infer<typeof VariableSchema>;
export type Computation = z.infer<typeof ComputationSchema>;
export type EquationSpec = z.infer<typeof EquationSpecSchema>;
export type SolutionStep = z.infer<typeof SolutionStepSchema>;
export type SolutionDraft = z.infer<typeof SolutionDraftSchema>;
export type CQPart = z.infer<typeof CQPartSchema>;
export type GeneratedItem = z.infer<typeof GeneratedItemSchema>;
export type GenerationBatch = z.infer<typeof GenerationBatchSchema>;
