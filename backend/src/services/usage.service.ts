import { Types } from "mongoose";
import { isDbReady } from "../config/db.js";
import { env } from "../config/env.js";
import { Errors } from "../core/errors.js";
import { agentRunRepository } from "../repositories/agentRun.repository.js";
import { jobRepository } from "../repositories/job.repository.js";
import { LLMUsage } from "./llm/provider.interface.js";

export class BudgetExceededError extends Error {
  constructor(
    public readonly currentCostUsd: number,
    public readonly maxCostUsd: number
  ) {
    super(`Document budget exceeded: $${currentCostUsd.toFixed(4)} > $${maxCostUsd.toFixed(2)}`);
    this.name = "BudgetExceededError";
  }
}

export class UsageService {
  async ensureWithinBudget(jobId: string, maxCostUsd: number = env.MAX_COST_USD_PER_DOC): Promise<void> {
    if (!isDbReady() && env.NODE_ENV === "test") return;
    const job = await jobRepository.findById(jobId);
    if (!job) {
      throw Errors.notFound("JOB_NOT_FOUND", "প্রসেসিং জব পাওয়া যায়নি।");
    }
    if (job.costUsd >= maxCostUsd) {
      throw new BudgetExceededError(job.costUsd, maxCostUsd);
    }
  }

  async recordRun(params: {
    jobId: string;
    documentId: string;
    topicId?: string | null;
    agent: string;
    node: string;
    provider: string;
    modelName: string;
    promptName: string;
    promptVersion: string;
    attempt: number;
    usage: LLMUsage;
    outcome: "SUCCESS" | "RETRY" | "FAILED";
    error?: Record<string, unknown> | null;
    startedAt: Date;
    finishedAt: Date;
  }): Promise<void> {
    if (!isDbReady() && env.NODE_ENV === "test") return;
    await agentRunRepository.create({
      jobId: new Types.ObjectId(params.jobId),
      documentId: new Types.ObjectId(params.documentId),
      topicId: params.topicId ? new Types.ObjectId(params.topicId) : null,
      agent: params.agent,
      node: params.node,
      provider: params.provider,
      modelName: params.modelName,
      promptName: params.promptName,
      promptVersion: params.promptVersion,
      attempt: params.attempt,
      inputTokens: params.usage.inputTokens,
      outputTokens: params.usage.outputTokens,
      costUsd: params.usage.costUsd,
      latencyMs: params.usage.latencyMs,
      outcome: params.outcome,
      error: params.error ?? null,
      startedAt: params.startedAt,
      finishedAt: params.finishedAt,
    });

    if (params.usage.costUsd > 0) {
      await jobRepository.incrementCost(params.jobId, params.usage.costUsd);
    }
  }
}

export const usageService = new UsageService();
