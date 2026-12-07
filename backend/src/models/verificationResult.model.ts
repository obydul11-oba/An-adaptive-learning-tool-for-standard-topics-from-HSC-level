import mongoose, { Document, Schema, Types } from "mongoose";
import { VERIFIER_TYPES, VerifierType } from "../schemas/enums.js";

export interface IVerificationResult extends Document {
  documentId: Types.ObjectId;
  questionId: Types.ObjectId;
  solutionId: Types.ObjectId | null;
  stage: string;
  checkName: string;
  verifierType: VerifierType;
  passed: boolean;
  severity: "HARD" | "SOFT";
  score: number | null;
  details: Record<string, unknown>;
  modelName: string | null;
  agentRunId: Types.ObjectId | null;
  reviewerId: Types.ObjectId | null;
  createdAt: Date;
}

const verificationResultSchema = new Schema<IVerificationResult>(
  {
    documentId: { type: Schema.Types.ObjectId, ref: "Document", required: true },
    questionId: { type: Schema.Types.ObjectId, ref: "Question", required: true },
    solutionId: { type: Schema.Types.ObjectId, ref: "Solution", default: null },
    stage: { type: String, required: true },
    checkName: { type: String, required: true },
    verifierType: { type: String, enum: VERIFIER_TYPES, required: true },
    passed: { type: Boolean, required: true },
    severity: { type: String, enum: ["HARD", "SOFT"], required: true },
    score: { type: Number, default: null },
    details: { type: Schema.Types.Mixed, default: {} },
    modelName: { type: String, default: null },
    agentRunId: { type: Schema.Types.ObjectId, ref: "AgentRun", default: null },
    reviewerId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: "verification_results",
  }
);

verificationResultSchema.index({ questionId: 1 });
verificationResultSchema.index({ documentId: 1 });
verificationResultSchema.index({ checkName: 1, passed: 1 });

export const VerificationResultModel = mongoose.model<IVerificationResult>(
  "VerificationResult",
  verificationResultSchema
);
