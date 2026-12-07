import mongoose, { Document, Schema, Types } from "mongoose";
import { CHUNK_TYPES, ChunkType } from "../schemas/enums.js";

export interface IContentChunk extends Document {
  documentId: Types.ObjectId;
  chapterId: Types.ObjectId;
  topicId: Types.ObjectId;
  chunkType: ChunkType;
  seq: number;
  pageStart: number;
  pageEnd: number;
  printedLabels: string[];
  textDisplay: string;
  textSearch: string;
  tokenCount: number;
  containsFormula: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const contentChunkSchema = new Schema<IContentChunk>(
  {
    documentId: { type: Schema.Types.ObjectId, ref: "Document", required: true },
    chapterId: { type: Schema.Types.ObjectId, ref: "Chapter", required: true },
    topicId: { type: Schema.Types.ObjectId, ref: "Topic", required: true },
    chunkType: { type: String, enum: CHUNK_TYPES, required: true },
    seq: { type: Number, required: true, min: 0 },
    pageStart: { type: Number, required: true, min: 0 },
    pageEnd: { type: Number, required: true, min: 0 },
    printedLabels: { type: [String], default: [] },
    textDisplay: { type: String, required: true },
    textSearch: { type: String, required: true },
    tokenCount: { type: Number, required: true, min: 0 },
    containsFormula: { type: Boolean, default: false, required: true },
  },
  {
    timestamps: true,
    collection: "content_chunks",
  }
);

// default_language: "none" disables English stemming so Bengali tokens stay intact
contentChunkSchema.index(
  { textSearch: "text" },
  { default_language: "none", name: "content_chunks_text_idx" }
);
contentChunkSchema.index({ documentId: 1, topicId: 1, seq: 1 }, { unique: true });

export const ContentChunkModel = mongoose.model<IContentChunk>(
  "ContentChunk",
  contentChunkSchema
);
