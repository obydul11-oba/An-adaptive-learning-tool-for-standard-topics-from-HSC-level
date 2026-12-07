import mongoose, { Document, Schema, Types } from "mongoose";

export interface IChapter extends Document {
  documentId: Types.ObjectId;
  subjectId: Types.ObjectId;
  titleBn: string;
  titleEn: string | null;
  overviewBn: string;
  analysisVersion: number;
  pageStart: number;
  pageEnd: number;
  createdAt: Date;
  updatedAt: Date;
}

const chapterSchema = new Schema<IChapter>(
  {
    documentId: { type: Schema.Types.ObjectId, ref: "Document", required: true },
    subjectId: { type: Schema.Types.ObjectId, ref: "Subject", required: true },
    titleBn: { type: String, required: true, trim: true },
    titleEn: { type: String, default: null, trim: true },
    overviewBn: { type: String, default: "", required: true },
    analysisVersion: { type: Number, default: 1, required: true },
    pageStart: { type: Number, required: true, min: 0 },
    pageEnd: { type: Number, required: true, min: 0 },
  },
  {
    timestamps: true,
    collection: "chapters",
  }
);

chapterSchema.index({ documentId: 1, analysisVersion: 1 }, { unique: true });

export const ChapterModel = mongoose.model<IChapter>("Chapter", chapterSchema);
