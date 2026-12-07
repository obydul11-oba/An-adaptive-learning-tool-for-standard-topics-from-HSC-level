import mongoose, { Document, Schema, Types } from "mongoose";
import { JOB_STATUSES, JobStatus } from "../schemas/enums.js";

export interface IQualitySummary {
  good: number;
  fair: number;
  poor: number;
  unreadable: number;
  unreadablePages: string[];
}

export interface IDocument extends Document {
  userId: Types.ObjectId;
  subjectId: Types.ObjectId;
  subjectCode: string;
  title: string | null;
  originalFilename: string;
  storagePath: string;
  fileSha256: string;
  fileSizeBytes: number;
  pageCount: number;
  status: JobStatus;
  statusMessageBn: string;
  qualitySummary: IQualitySummary | null;
  chapterId: Types.ObjectId | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const documentSchema = new Schema<IDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    subjectId: {
      type: Schema.Types.ObjectId,
      ref: "Subject",
      required: true,
    },
    subjectCode: {
      type: String,
      required: true,
      lowercase: true,
    },
    title: {
      type: String,
      default: null,
      trim: true,
    },
    originalFilename: {
      type: String,
      required: true,
    },
    storagePath: {
      type: String,
      required: true,
    },
    fileSha256: {
      type: String,
      required: true,
    },
    fileSizeBytes: {
      type: Number,
      required: true,
    },
    pageCount: {
      type: Number,
      required: true,
    },
    status: {
      type: String,
      enum: JOB_STATUSES,
      default: "UPLOADED",
      required: true,
    },
    statusMessageBn: {
      type: String,
      default: "ফাইল আপলোড হয়েছে, প্রক্রিয়াকরণের জন্য অপেক্ষমাণ।",
      required: true,
    },
    qualitySummary: {
      type: Schema.Types.Mixed,
      default: null,
    },
    chapterId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "documents",
  }
);

documentSchema.index({ userId: 1, createdAt: -1 });
documentSchema.index({ userId: 1, fileSha256: 1, deletedAt: 1 });
documentSchema.index({ status: 1 });

export const DocumentModel = mongoose.model<IDocument>("Document", documentSchema);
