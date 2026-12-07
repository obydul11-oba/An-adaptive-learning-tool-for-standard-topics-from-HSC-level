import mongoose, { Document, Schema, Types } from "mongoose";

export interface IAgentRun extends Document {
  jobId: Types.ObjectId;
  documentId: Types.ObjectId;
  topicId: Types.ObjectId | null;
  agent: string;
  node: string;
  provider: string;
  modelName: string;
  promptName: string;
  promptVersion: string;
  attempt: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  outcome: "SUCCESS" | "RETRY" | "FAILED";
  error: Record<string, unknown> | null;
  startedAt: Date;
  finishedAt: Date;
}

const agentRunSchema = new Schema<IAgentRun>(
  {
    jobId: { type: Schema.Types.ObjectId, ref: "ProcessingJob", required: true },
    documentId: { type: Schema.Types.ObjectId, ref: "Document", required: true },
    topicId: { type: Schema.Types.ObjectId, default: null },
    agent: { type: String, required: true },
    node: { type: String, required: true },
    provider: { type: String, required: true },
    modelName: { type: String, required: true },
    promptName: { type: String, required: true },
    promptVersion: { type: String, required: true },
    attempt: { type: Number, default: 1, required: true },
    inputTokens: { type: Number, default: 0, required: true },
    outputTokens: { type: Number, default: 0, required: true },
    costUsd: { type: Number, default: 0, required: true },
    latencyMs: { type: Number, default: 0, required: true },
    outcome: { type: String, enum: ["SUCCESS", "RETRY", "FAILED"], required: true },
    error: { type: Schema.Types.Mixed, default: null },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date, required: true },
  },
  {
    collection: "agent_runs",
  }
);

agentRunSchema.index({ jobId: 1, startedAt: 1 });
agentRunSchema.index({ documentId: 1 });
agentRunSchema.index({ agent: 1, outcome: 1 });

export const AgentRunModel = mongoose.model<IAgentRun>("AgentRun", agentRunSchema);
