import { z } from "zod";
import { env } from "../../config/env.js";
import {
  DEFAULT_LLM_ROLES,
  FALLBACK_MODELS,
  GLOBAL_LLM_MAX_CONCURRENCY,
  LlmRole,
} from "../../config/llm.config.js";
import { logger } from "../../core/logger.js";
import { usageService } from "../usage.service.js";
import { GeminiProvider } from "./gemini.adapter.js";
import { LLMProvider, LLMUsage, LlmTransientError } from "./provider.interface.js";

class Semaphore {
  private queue: Array<() => void> = [];
  private active = 0;

  constructor(private readonly max: number) {}

  async acquire(): Promise<() => void> {
    if (this.active < this.max) {
      this.active++;
      return () => this.release();
    }
    return new Promise((resolve) => {
      this.queue.push(() => {
        this.active++;
        resolve(() => this.release());
      });
    });
  }

  private release(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.queue.shift();
    if (next) next();
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface RunTrackingMeta {
  jobId: string;
  documentId: string;
  topicId?: string | null;
  agent: string;
  node: string;
  promptName: string;
  promptVersion: string;
  maxCostUsd?: number;
  modelOverrides?: Record<string, string>;
}

export class ModelRouter {
  private readonly providers = new Map<string, LLMProvider>();
  private readonly globalSemaphore = new Semaphore(GLOBAL_LLM_MAX_CONCURRENCY);
  private readonly roleSemaphores = new Map<LlmRole, Semaphore>();

  constructor(defaultProviders?: Record<string, LLMProvider>) {
    if (defaultProviders) {
      for (const [k, v] of Object.entries(defaultProviders)) {
        this.providers.set(k, v);
      }
    } else {
      this.providers.set("gemini", new GeminiProvider(env.GEMINI_API_KEY));
    }
  }

  registerProvider(name: string, provider: LLMProvider): void {
    this.providers.set(name, provider);
  }

  removeProvider(name: string): void {
    this.providers.delete(name);
  }

  hasConfiguredProvider(): boolean {
    return this.providers.has("fake") || Boolean(env.GEMINI_API_KEY);
  }

  private getRoleSemaphore(role: LlmRole): Semaphore {
    let sem = this.roleSemaphores.get(role);
    if (!sem) {
      sem = new Semaphore(DEFAULT_LLM_ROLES[role].maxConcurrency);
      this.roleSemaphores.set(role, sem);
    }
    return sem;
  }

  resolveModelForRole(role: LlmRole, overrides?: Record<string, string>): {
    provider: string;
    model: string;
    temperature: number;
    maxOutputTokens: number;
  } {
    const spec = DEFAULT_LLM_ROLES[role];
    const override = overrides?.[role];
    if (override && override.includes(":")) {
      const [provider, model] = override.split(":", 2);
      if (provider && model) {
        return {
          provider,
          model,
          temperature: spec.temperature,
          maxOutputTokens: spec.maxOutputTokens,
        };
      }
    }

    // Prefer explicitly registered fake provider (used in tests/offline runs) unless overridden
    if (this.providers.has("fake") && !override) {
      return {
        provider: "fake",
        model: "fake-model",
        temperature: spec.temperature,
        maxOutputTokens: spec.maxOutputTokens,
      };
    }

    return {
      provider: spec.provider,
      model: spec.model,
      temperature: spec.temperature,
      maxOutputTokens: spec.maxOutputTokens,
    };
  }

  async generateStructured<T extends z.ZodTypeAny>(params: {
    role: LlmRole;
    system: string;
    user: string;
    schema: T;
    schemaDescription?: string;
    images?: Buffer[];
    tracking: RunTrackingMeta;
  }): Promise<{ parsed: z.infer<T>; usage: LLMUsage; modelUsed: string }> {
    const { role, tracking } = params;
    await usageService.ensureWithinBudget(tracking.jobId, tracking.maxCostUsd);

    const primary = this.resolveModelForRole(role, tracking.modelOverrides);
    const candidates = [
      { provider: primary.provider, model: primary.model },
      ...(primary.provider !== "fake" ? (FALLBACK_MODELS[role] ?? []) : []),
    ];

    const releaseGlobal = await this.globalSemaphore.acquire();
    const releaseRole = await this.getRoleSemaphore(role).acquire();

    try {
      let lastError: unknown;

      for (const candidate of candidates) {
        const provider = this.providers.get(candidate.provider);
        if (!provider) continue;

        for (let attempt = 1; attempt <= 3; attempt++) {
          const startedAt = new Date();
          try {
            const res = await provider.generateStructured({
              system: params.system,
              user: params.user,
              schema: params.schema,
              schemaDescription: params.schemaDescription,
              model: candidate.model,
              temperature: primary.temperature,
              maxOutputTokens: primary.maxOutputTokens,
              images: params.images,
            });

            await usageService.recordRun({
              jobId: tracking.jobId,
              documentId: tracking.documentId,
              topicId: tracking.topicId,
              agent: tracking.agent,
              node: tracking.node,
              provider: provider.providerName,
              modelName: candidate.model,
              promptName: tracking.promptName,
              promptVersion: tracking.promptVersion,
              attempt,
              usage: res.usage,
              outcome: "SUCCESS",
              startedAt,
              finishedAt: new Date(),
            });

            return {
              parsed: res.parsed,
              usage: res.usage,
              modelUsed: `${provider.providerName}:${candidate.model}`,
            };
          } catch (err) {
            lastError = err;
            const isTransient = err instanceof LlmTransientError;
            await usageService.recordRun({
              jobId: tracking.jobId,
              documentId: tracking.documentId,
              topicId: tracking.topicId,
              agent: tracking.agent,
              node: tracking.node,
              provider: provider.providerName,
              modelName: candidate.model,
              promptName: tracking.promptName,
              promptVersion: tracking.promptVersion,
              attempt,
              usage: {
                inputTokens: 0,
                outputTokens: 0,
                costUsd: 0,
                latencyMs: Date.now() - startedAt.getTime(),
              },
              outcome: isTransient && attempt < 3 ? "RETRY" : "FAILED",
              error: { message: err instanceof Error ? err.message : String(err) },
              startedAt,
              finishedAt: new Date(),
            });

            if (isTransient && attempt < 3) {
              const backoffMs = 500 * Math.pow(2, attempt - 1);
              logger.warn({ role, candidate, attempt, backoffMs }, "Transient LLM error; backing off");
              await sleep(backoffMs);
              continue;
            }
            break;
          }
        }
      }

      throw lastError instanceof Error ? lastError : new Error("All LLM candidates failed");
    } finally {
      releaseRole();
      releaseGlobal();
    }
  }
}

export const modelRouter = new ModelRouter();
