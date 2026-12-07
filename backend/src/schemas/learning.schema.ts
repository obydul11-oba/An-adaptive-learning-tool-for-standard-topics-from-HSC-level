import { z } from "zod";
import { PRACTICE_TIERS, QTYPES, QUESTION_STATUSES, SELF_ASSESSMENTS } from "./enums.js";

const objectIdRegex = /^[a-f\d]{24}$/i;

export const topicQuestionsQuerySchema = z.object({
  tier: z.enum(PRACTICE_TIERS).optional(),
  type: z.enum(QTYPES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().regex(objectIdRegex).optional(),
});

export const recordAttemptBodySchema = z.object({
  selectedOption: z.number().int().nullable().optional().default(null),
  answerText: z.string().max(2000).nullable().optional().default(null),
  selfAssessment: z.enum(SELF_ASSESSMENTS).nullable().optional().default(null),
  viewedSolution: z.boolean().optional().default(false),
  timeSpentS: z.number().int().min(0).max(86400).optional().default(0),
});

export const reportQuestionBodySchema = z.object({
  reason: z.string().trim().min(3, "অনুগ্রহ করে সমস্যার বিবরণ লিখুন।").max(1000),
});

export const adminReviewQueueQuerySchema = z.object({
  status: z.enum(QUESTION_STATUSES).default("NEEDS_REVIEW"),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().regex(objectIdRegex).optional(),
});

export const adminReviewActionBodySchema = z.object({
  action: z.enum(["APPROVE", "REJECT", "EDIT"]),
  note: z.string().max(1000).optional().default(""),
  editedQuestion: z
    .object({
      questionBn: z.string().min(1).optional(),
      optionsBn: z.array(z.string().min(1)).length(4).optional(),
      correctOption: z.number().int().min(0).max(3).optional(),
      shortAnswerBn: z.string().min(1).optional(),
      finalAnswer: z.string().nullable().optional(),
      explanationBn: z.string().nullable().optional(),
      steps: z
        .array(
          z.object({
            titleBn: z.string().min(1),
            bodyBn: z.string().min(1),
            latex: z.string().nullable().optional(),
          })
        )
        .optional(),
    })
    .optional(),
});

export type TopicQuestionsQuery = z.infer<typeof topicQuestionsQuerySchema>;
export type RecordAttemptBody = z.infer<typeof recordAttemptBodySchema>;
export type AdminReviewActionBody = z.infer<typeof adminReviewActionBodySchema>;
