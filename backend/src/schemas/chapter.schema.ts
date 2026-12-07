import { z } from "zod";
import { KNOWLEDGE_TYPES } from "./enums.js";

export const TopicOutlineItemSchema = z.object({
  key: z.string().min(1).max(40), // e.g. "1.1", "1.2.1"
  titleBn: z.string().min(1).max(300),
  titleEn: z.string().nullable().optional().default(null),
  parentKey: z.string().nullable().optional().default(null),
  printedStart: z.string().min(1),
  printedEnd: z.string().min(1),
});

export const ChapterOutlineSchema = z.object({
  chapterTitleBn: z.string().min(1).max(300),
  chapterTitleEn: z.string().nullable().optional().default(null),
  topics: z.array(TopicOutlineItemSchema).min(1),
});

export const KnowledgeDraftSchema = z.object({
  itemType: z.enum(KNOWLEDGE_TYPES),
  titleBn: z.string().min(1).max(300),
  contentBn: z.string().min(1),
  latex: z.string().nullable().optional().default(null),
  payload: z.record(z.unknown()).optional().default({}),
  confidence: z.enum(["HIGH", "LOW"]).default("HIGH"),
  printedPage: z.string().min(1),
});

export const SubtopicDraftSchema = z.object({
  key: z.string().min(1).max(40),
  titleBn: z.string().min(1).max(300),
  printedStart: z.string().min(1),
  printedEnd: z.string().min(1),
  summaryBn: z.string().min(1),
});

export const SectionAnalysisSchema = z.object({
  topicKey: z.string().min(1),
  summaryBn: z.string().min(1),
  subtopics: z.array(SubtopicDraftSchema).optional().default([]),
  items: z.array(KnowledgeDraftSchema).optional().default([]),
  mentions: z.array(z.string()).optional().default([]),
});

export const DependencyDraftSchema = z.object({
  topicKey: z.string().min(1),
  requiresKey: z.string().min(1),
  kind: z.enum(["PREREQUISITE", "RELATED"]).default("PREREQUISITE"),
  rationale: z.string().min(1),
  evidencePages: z.array(z.string()).optional().default([]),
});

export const ReconciliationOutputSchema = z.object({
  chapterTitleBn: z.string().min(1),
  overviewBn: z.string().min(1),
  duplicateKeysToMerge: z
    .array(
      z.object({
        keepKey: z.string().min(1),
        dropKey: z.string().min(1),
      })
    )
    .optional()
    .default([]),
  dependencies: z.array(DependencyDraftSchema).optional().default([]),
});

export type TopicOutlineItem = z.infer<typeof TopicOutlineItemSchema>;
export type ChapterOutline = z.infer<typeof ChapterOutlineSchema>;
export type KnowledgeDraft = z.infer<typeof KnowledgeDraftSchema>;
export type SectionAnalysis = z.infer<typeof SectionAnalysisSchema>;
export type DependencyDraft = z.infer<typeof DependencyDraftSchema>;
export type ReconciliationOutput = z.infer<typeof ReconciliationOutputSchema>;
