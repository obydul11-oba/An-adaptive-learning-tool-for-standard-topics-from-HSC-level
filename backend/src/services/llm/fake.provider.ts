import { z } from "zod";
import {
  LLMProvider,
  LLMUsage,
  StructuredLLMRequest,
  TextLLMRequest,
} from "./provider.interface.js";

export type FakeResponseHandler = (req: {
  system: string;
  user: string;
  model: string;
  attempt: number;
}) => unknown;

/**
 * Deterministic fake LLM provider for offline unit/integration tests and CI pipelines.
 */
export class FakeLLMProvider implements LLMProvider {
  readonly providerName = "fake";
  private callCount = 0;

  constructor(private readonly responder: FakeResponseHandler) {}

  async generateText(req: TextLLMRequest): Promise<{ text: string; usage: LLMUsage }> {
    this.callCount++;
    const out = this.responder({
      system: req.system,
      user: req.user,
      model: req.model,
      attempt: this.callCount,
    });
    const text = typeof out === "string" ? out : JSON.stringify(out);
    return {
      text,
      usage: { inputTokens: 120, outputTokens: 60, costUsd: 0, latencyMs: 5 },
    };
  }

  async generateStructured<T extends z.ZodTypeAny>(
    req: StructuredLLMRequest<T>
  ): Promise<{ parsed: z.infer<T>; usage: LLMUsage; rawText: string }> {
    const totalUsage: LLMUsage = {
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs: 0,
    };

    let lastError = "";
    for (let attempt = 1; attempt <= 3; attempt++) {
      this.callCount++;
      const raw = this.responder({
        system: req.system,
        user: attempt === 1 ? req.user : `${req.user}\nValidation feedback: ${lastError}`,
        model: req.model,
        attempt: this.callCount,
      });

      totalUsage.inputTokens += 150;
      totalUsage.outputTokens += 80;
      totalUsage.latencyMs += 5;

      const rawText = typeof raw === "string" ? raw : JSON.stringify(raw);
      try {
        const obj = typeof raw === "string" ? JSON.parse(raw) : raw;
        const parsed = req.schema.parse(obj);
        return { parsed, usage: totalUsage, rawText };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    throw new Error(`FakeLLMProvider failed schema validation: ${lastError}`);
  }
}
