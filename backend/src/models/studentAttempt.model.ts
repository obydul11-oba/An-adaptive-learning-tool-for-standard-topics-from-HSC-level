import mongoose, { Document, Schema, Types } from "mongoose";
import { SELF_ASSESSMENTS, SelfAssessment } from "../schemas/enums.js";

export { SELF_ASSESSMENTS };
export type { SelfAssessment };

export interface IStudentAttempt extends Document {
  userId: Types.ObjectId;
  documentId: Types.ObjectId;
  chapterId: Types.ObjectId;
  topicId: Types.ObjectId;
  questionId: Types.ObjectId;
  selectedOption: number | null;
  answerText: string | null;
  isCorrect: boolean | null;
  selfAssessment: SelfAssessment | null;
  viewedSolution: boolean;
  timeSpentS: number;
  attemptedAt: Date;
}

const studentAttemptSchema = new Schema<IStudentAttempt>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    documentId: { type: Schema.Types.ObjectId, ref: "Document", required: true },
    chapterId: { type: Schema.Types.ObjectId, ref: "Chapter", required: true },
    topicId: { type: Schema.Types.ObjectId, ref: "Topic", required: true },
    questionId: { type: Schema.Types.ObjectId, ref: "Question", required: true },
    selectedOption: { type: Number, default: null },
    answerText: { type: String, default: null },
    isCorrect: { type: Boolean, default: null },
    selfAssessment: { type: String, enum: [...SELF_ASSESSMENTS, null], default: null },
    viewedSolution: { type: Boolean, default: false, required: true },
    timeSpentS: { type: Number, default: 0, min: 0, required: true },
    attemptedAt: { type: Date, default: () => new Date(), required: true },
  },
  {
    collection: "student_attempts",
  }
);

studentAttemptSchema.index({ userId: 1, attemptedAt: -1 });
studentAttemptSchema.index({ userId: 1, topicId: 1 });
studentAttemptSchema.index({ questionId: 1 });
studentAttemptSchema.index({ documentId: 1 });

export const StudentAttemptModel = mongoose.model<IStudentAttempt>(
  "StudentAttempt",
  studentAttemptSchema
);
