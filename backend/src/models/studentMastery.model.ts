import mongoose, { Document, Schema, Types } from "mongoose";

export interface IStudentMastery extends Document {
  userId: Types.ObjectId;
  topicId: Types.ObjectId;
  attemptsCount: number;
  correctCount: number;
  masteryScore: number;
  lastAttemptAt: Date;
  modelVersion: string;
  updatedAt: Date;
}

const studentMasterySchema = new Schema<IStudentMastery>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    topicId: { type: Schema.Types.ObjectId, ref: "Topic", required: true },
    attemptsCount: { type: Number, default: 0, min: 0, required: true },
    correctCount: { type: Number, default: 0, min: 0, required: true },
    masteryScore: { type: Number, default: 0, min: 0, max: 1, required: true },
    lastAttemptAt: { type: Date, required: true },
    modelVersion: { type: String, default: "mvp_rollup_v1", required: true },
  },
  {
    timestamps: { createdAt: false, updatedAt: true },
    collection: "student_mastery",
  }
);

studentMasterySchema.index({ userId: 1, topicId: 1 }, { unique: true });

export const StudentMasteryModel = mongoose.model<IStudentMastery>(
  "StudentMastery",
  studentMasterySchema
);
