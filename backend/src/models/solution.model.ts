import mongoose, { Document, Schema, Types } from "mongoose";
import { SolutionStep, SourceRef } from "../schemas/question.schema.js";

export interface ICQPartSolution {
  label: "ক" | "খ" | "গ" | "ঘ";
  shortAnswerBn: string;
  steps: SolutionStep[];
  finalAnswer: string | null;
  explanationBn: string | null;
  formulasUsed: string[];
  textbookReference: SourceRef;
}

export interface ISolution extends Document {
  documentId: Types.ObjectId;
  questionId: Types.ObjectId;
  version: number;
  isCurrent: boolean;
  shortAnswerBn: string;
  steps: SolutionStep[];
  cqPartSolutions: ICQPartSolution[] | null;
  finalAnswer: string | null;
  explanationBn: string | null;
  formulasUsed: string[];
  textbookReference: SourceRef;
  agentRunId: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const solutionSchema = new Schema<ISolution>(
  {
    documentId: { type: Schema.Types.ObjectId, ref: "Document", required: true },
    questionId: { type: Schema.Types.ObjectId, ref: "Question", required: true },
    version: { type: Number, default: 1, required: true, min: 1 },
    isCurrent: { type: Boolean, default: true, required: true },
    shortAnswerBn: { type: String, required: true },
    steps: { type: Schema.Types.Mixed, default: [] },
    cqPartSolutions: { type: Schema.Types.Mixed, default: null },
    finalAnswer: { type: String, default: null },
    explanationBn: { type: String, default: null },
    formulasUsed: { type: [String], default: [] },
    textbookReference: { type: Schema.Types.Mixed, required: true },
    agentRunId: { type: Schema.Types.ObjectId, ref: "AgentRun", default: null },
  },
  {
    timestamps: true,
    collection: "solutions",
  }
);

solutionSchema.index(
  { questionId: 1 },
  { unique: true, partialFilterExpression: { isCurrent: true } }
);
solutionSchema.index({ questionId: 1, version: 1 }, { unique: true });
solutionSchema.index({ documentId: 1 });

export const SolutionModel = mongoose.model<ISolution>("Solution", solutionSchema);
