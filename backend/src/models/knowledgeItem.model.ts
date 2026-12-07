import mongoose, { Document, Schema, Types } from "mongoose";
import { KNOWLEDGE_TYPES, KnowledgeType } from "../schemas/enums.js";

export interface IKnowledgeSourcePages {
  printedPages: string[];
  pdfIndices: number[];
}

export interface IKnowledgeItem extends Document {
  chapterId: Types.ObjectId;
  topicId: Types.ObjectId;
  itemType: KnowledgeType;
  titleBn: string;
  contentBn: string;
  latex: string | null;
  payload: Record<string, unknown>;
  confidence: "HIGH" | "LOW";
  sourcePages: IKnowledgeSourcePages;
  createdAt: Date;
  updatedAt: Date;
}

const knowledgeItemSchema = new Schema<IKnowledgeItem>(
  {
    chapterId: { type: Schema.Types.ObjectId, ref: "Chapter", required: true },
    topicId: { type: Schema.Types.ObjectId, ref: "Topic", required: true },
    itemType: { type: String, enum: KNOWLEDGE_TYPES, required: true },
    titleBn: { type: String, required: true, trim: true },
    contentBn: { type: String, required: true },
    latex: { type: String, default: null },
    payload: { type: Schema.Types.Mixed, default: {} },
    confidence: { type: String, enum: ["HIGH", "LOW"], default: "HIGH", required: true },
    sourcePages: { type: Schema.Types.Mixed, required: true },
  },
  {
    timestamps: true,
    collection: "knowledge_items",
  }
);

knowledgeItemSchema.index({ topicId: 1, itemType: 1 });
knowledgeItemSchema.index({ chapterId: 1 });

export const KnowledgeItemModel = mongoose.model<IKnowledgeItem>(
  "KnowledgeItem",
  knowledgeItemSchema
);
