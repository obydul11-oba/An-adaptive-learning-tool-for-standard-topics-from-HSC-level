import mongoose, { Document, Schema, Types } from "mongoose";
import { TOPIC_STAGES, TopicStage } from "../schemas/enums.js";

export interface ITopic extends Document {
  chapterId: Types.ObjectId;
  parentTopicId: Types.ObjectId | null;
  key: string;
  titleBn: string;
  titleEn: string | null;
  summaryBn: string;
  position: number;
  pageStart: number;
  pageEnd: number;
  printedStart: string;
  printedEnd: string;
  complexityScore: number | null;
  complexityLevel: 1 | 2 | 3 | null;
  complexityFeatures: Record<string, number> | null;
  rubricJustification: string | null;
  importanceScore: number | null;
  isEssential: boolean;
  priorityRank: number | null;
  questionBudget: number | null;
  levelTargets: { 1: number; 2: number; 3: number } | null;
  pipelineStage: TopicStage;
  analysisVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

const topicSchema = new Schema<ITopic>(
  {
    chapterId: { type: Schema.Types.ObjectId, ref: "Chapter", required: true },
    parentTopicId: { type: Schema.Types.ObjectId, ref: "Topic", default: null },
    key: { type: String, required: true, trim: true },
    titleBn: { type: String, required: true, trim: true },
    titleEn: { type: String, default: null, trim: true },
    summaryBn: { type: String, default: "" },
    position: { type: Number, default: 0, required: true },
    pageStart: { type: Number, required: true, min: 0 },
    pageEnd: { type: Number, required: true, min: 0 },
    printedStart: { type: String, required: true },
    printedEnd: { type: String, required: true },
    complexityScore: { type: Number, default: null },
    complexityLevel: { type: Number, enum: [1, 2, 3, null], default: null },
    complexityFeatures: { type: Schema.Types.Mixed, default: null },
    rubricJustification: { type: String, default: null },
    importanceScore: { type: Number, default: null },
    isEssential: { type: Boolean, default: false, required: true },
    priorityRank: { type: Number, default: null },
    questionBudget: { type: Number, default: null },
    levelTargets: { type: Schema.Types.Mixed, default: null },
    pipelineStage: { type: String, enum: TOPIC_STAGES, default: "PENDING", required: true },
    analysisVersion: { type: Number, default: 1, required: true },
  },
  {
    timestamps: true,
    collection: "topics",
  }
);

topicSchema.index({ chapterId: 1, key: 1 }, { unique: true });
topicSchema.index({ chapterId: 1, priorityRank: 1 });
topicSchema.index({ parentTopicId: 1 });

export const TopicModel = mongoose.model<ITopic>("Topic", topicSchema);
