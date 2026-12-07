import mongoose, { Document, Schema, Types } from "mongoose";
import { QTYPES, QUESTION_STATUSES, QType, QuestionStatus } from "../schemas/enums.js";
import { Computation, CQPart, EquationSpec, SourceRef } from "../schemas/question.schema.js";

export interface IQuestion extends Document {
  questionGroupId: string;
  version: number;
  supersedesId: Types.ObjectId | null;
  documentId: Types.ObjectId;
  chapterId: Types.ObjectId;
  topicId: Types.ObjectId;
  subtopicId: Types.ObjectId | null;
  qtype: QType;
  level: 1 | 2 | 3;
  questionBn: string;
  options: string[] | null;
  correctOption: number | null;
  cqParts: CQPart[] | null;
  computation: Computation | null;
  equation: EquationSpec | null;
  marks: number | null;
  source: SourceRef;
  status: QuestionStatus;
  contentHash: string;
  agentRunId: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const questionSchema = new Schema<IQuestion>(
  {
    questionGroupId: { type: String, required: true },
    version: { type: Number, default: 1, required: true, min: 1 },
    supersedesId: { type: Schema.Types.ObjectId, ref: "Question", default: null },
    documentId: { type: Schema.Types.ObjectId, ref: "Document", required: true },
    chapterId: { type: Schema.Types.ObjectId, ref: "Chapter", required: true },
    topicId: { type: Schema.Types.ObjectId, ref: "Topic", required: true },
    subtopicId: { type: Schema.Types.ObjectId, ref: "Topic", default: null },
    qtype: { type: String, enum: QTYPES, required: true },
    level: { type: Number, enum: [1, 2, 3], required: true },
    questionBn: { type: String, required: true },
    options: { type: [String], default: null },
    correctOption: { type: Number, default: null },
    cqParts: { type: Schema.Types.Mixed, default: null },
    computation: { type: Schema.Types.Mixed, default: null },
    equation: { type: Schema.Types.Mixed, default: null },
    marks: { type: Number, default: null },
    source: { type: Schema.Types.Mixed, required: true },
    status: { type: String, enum: QUESTION_STATUSES, default: "DRAFT", required: true },
    contentHash: { type: String, required: true },
    agentRunId: { type: Schema.Types.ObjectId, ref: "AgentRun", default: null },
  },
  {
    timestamps: true,
    collection: "questions",
  }
);

questionSchema.index({ questionGroupId: 1, version: 1 }, { unique: true });
questionSchema.index({ topicId: 1, status: 1, level: 1 });
questionSchema.index({ chapterId: 1, status: 1 });
questionSchema.index({ documentId: 1 });
questionSchema.index({ contentHash: 1 });

export const QuestionModel = mongoose.model<IQuestion>("Question", questionSchema);
