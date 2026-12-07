import { z } from "zod";

export const TopicRubricItemSchema = z.object({
  topicKey: z.string().min(1),
  abstraction: z.number().min(1).max(5),
  reasoning: z.number().min(1).max(5),
  derivationDepth: z.number().min(0).max(3),
  exerciseItemCount: z.number().int().min(0).optional().default(0),
  justification: z.string().min(1),
});

export const PrioritizationRubricOutputSchema = z.object({
  topics: z.array(TopicRubricItemSchema).min(1),
});

export const TopicPlanSchema = z.object({
  topicKey: z.string().min(1),
  topicId: z.string().min(1),
  priorityRank: z.number().int().positive(),
  essential: z.boolean(),
  questionBudget: z.number().int().min(0),
  levelTargets: z.object({
    1: z.number().int().min(0),
    2: z.number().int().min(0),
    3: z.number().int().min(0),
  }),
});

export const CoverageReportSchema = z.object({
  totalTopics: z.number().int().min(0),
  essentialTopics: z.number().int().min(0),
  coveredEssentialTopics: z.number().int().min(0),
  coverageRatio: z.number().min(0).max(1),
  uncoveredEssentialKeys: z.array(z.string()),
  chapterLevelTotals: z.object({
    1: z.number().int().min(0),
    2: z.number().int().min(0),
    3: z.number().int().min(0),
  }),
});

export type TopicRubricItem = z.infer<typeof TopicRubricItemSchema>;
export type PrioritizationRubricOutput = z.infer<typeof PrioritizationRubricOutputSchema>;
export type TopicPlan = z.infer<typeof TopicPlanSchema>;
export type CoverageReport = z.infer<typeof CoverageReportSchema>;
