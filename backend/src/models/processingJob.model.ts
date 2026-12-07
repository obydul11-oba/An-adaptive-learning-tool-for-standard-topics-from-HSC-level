import mongoose, { Document, Schema, Types } from "mongoose";
import { JOB_STATUSES, JobStatus, RunConfig } from "../schemas/enums.js";

export interface IJobProgress {
  percent: number;
  topicsTotal: number;
  topicsReady: number;
  messageBn: string;
}

export interface IProcessingJob extends Document {
  documentId: Types.ObjectId;
  userId: Types.ObjectId;
  status: JobStatus;
  stage: string;
  progress: IJobProgress;
  config: RunConfig;
  attempts: number;
  priority: number;
  lockedBy: string | null;
  heartbeatAt: Date | null;
  costUsd: number;
  checkpointState: Record<string, unknown> | null;
  error: Record<string, unknown> | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const processingJobSchema = new Schema<IProcessingJob>(
  {
    documentId: {
      type: Schema.Types.ObjectId,
      ref: "Document",
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: JOB_STATUSES,
      default: "QUEUED",
      required: true,
    },
    stage: {
      type: String,
      default: "queued",
      required: true,
    },
    progress: {
      type: Schema.Types.Mixed,
      default: () => ({
        percent: 5,
        topicsTotal: 0,
        topicsReady: 0,
        messageBn: "কাজের সারিতে অপেক্ষমাণ।",
      }),
      required: true,
    },
    config: {
      type: Schema.Types.Mixed,
      required: true,
    },
    attempts: {
      type: Number,
      default: 0,
      required: true,
    },
    priority: {
      type: Number,
      default: 100,
      required: true,
    },
    lockedBy: {
      type: String,
      default: null,
    },
    heartbeatAt: {
      type: Date,
      default: null,
    },
    costUsd: {
      type: Number,
      default: 0,
      required: true,
    },
    checkpointState: {
      type: Schema.Types.Mixed,
      default: null,
    },
    error: {
      type: Schema.Types.Mixed,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    finishedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "processing_jobs",
  }
);

processingJobSchema.index({ status: 1, priority: -1, createdAt: 1 });
processingJobSchema.index({ documentId: 1 });
processingJobSchema.index({ userId: 1, status: 1 });

export const ProcessingJobModel = mongoose.model<IProcessingJob>(
  "ProcessingJob",
  processingJobSchema
);
