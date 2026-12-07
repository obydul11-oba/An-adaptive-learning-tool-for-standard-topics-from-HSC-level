import { Types } from "mongoose";
import { AgentRunModel, IAgentRun } from "../models/agentRun.model.js";

export interface CreateAgentRunInput {
  jobId: Types.ObjectId;
  documentId: Types.ObjectId;
  topicId?: Types.ObjectId | null;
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
  error?: Record<string, unknown> | null;
  startedAt: Date;
  finishedAt: Date;
}

export class AgentRunRepository {
  async create(data: CreateAgentRunInput): Promise<IAgentRun> {
    return AgentRunModel.create(data);
  }

  async findByDocumentId(documentId: string | Types.ObjectId): Promise<IAgentRun[]> {
    return AgentRunModel.find({ documentId }).sort({ startedAt: 1 }).exec();
  }

  async sumCostByJobId(jobId: string | Types.ObjectId): Promise<number> {
    const res = await AgentRunModel.aggregate<{ total: number }>([
      { $match: { jobId: new Types.ObjectId(String(jobId)) } },
      { $group: { _id: null, total: { $sum: "$costUsd" } } },
    ]).exec();
    return res[0]?.total ?? 0;
  }
}

export const agentRunRepository = new AgentRunRepository();
