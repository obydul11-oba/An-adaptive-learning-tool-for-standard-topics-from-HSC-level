import { env } from "../../config/env.js";
import { PRICE_PER_MILLION_TOKENS } from "../../config/llm.config.js";
import { logger } from "../../core/logger.js";
import {
  LLMProvider,
  LLMUsage,
  LlmTransientError,
  StructuredLLMRequest,
  TextLLMRequest,
} from "./provider.interface.js";
import { z } from "zod";

export function computeTokenCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const price = PRICE_PER_MILLION_TOKENS[model];
  if (!price) {
    logger.warn({ model }, "Unknown model pricing; recording costUsd as 0");
    return 0;
  }
  const usd =
    (inputTokens / 1_000_000) * price.inputPerMillionUsd +
    (outputTokens / 1_000_000) * price.outputPerMillionUsd;
  return Number(usd.toFixed(6));
}

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1]!.trim() : trimmed;
}

interface GeminiCandidatePart {
  text?: string;
}

interface GeminiResponseJson {
  candidates?: Array<{
    content?: {
      parts?: GeminiCandidatePart[];
    };
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
  error?: {
    code?: number;
    message?: string;
  };
}

export class GeminiProvider implements LLMProvider {
  readonly providerName = "gemini";

  constructor(private readonly apiKey: string = env.GEMINI_API_KEY) {}

  private async callApi(params: {
    model: string;
    system: string;
    contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }>;
    temperature: number;
    maxOutputTokens: number;
    jsonMode: boolean;
  }): Promise<{ text: string; usage: LLMUsage }> {
    if (!this.apiKey) {
      throw new Error("GEMINI_API_KEY is not configured");
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      params.model
    )}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

    const started = Date.now();
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: params.system }],
        },
        contents: params.contents,
        generationConfig: {
          temperature: params.temperature,
          maxOutputTokens: params.maxOutputTokens,
          ...(params.jsonMode ? { responseMimeType: "application/json" } : {}),
        },
      }),
    });

    const latencyMs = Date.now() - started;

    if (res.status === 429 || res.status >= 500) {
      const bodyText = await res.text().catch(() => "");
      throw new LlmTransientError(
        `Gemini API transient error (${res.status}): ${bodyText.slice(0, 300)}`,
        res.status
      );
    }

    const json = (await res.json()) as GeminiResponseJson;
    if (!res.ok) {
      throw new Error(
        `Gemini API error (${res.status}): ${json.error?.message ?? "Unknown error"}`
      );
    }

    const text =
      json.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim() ?? "";

    const inputTokens = json.usageMetadata?.promptTokenCount ?? 0;
    const outputTokens = json.usageMetadata?.candidatesTokenCount ?? 0;
    const costUsd = computeTokenCostUsd(params.model, inputTokens, outputTokens);

    return {
      text,
      usage: { inputTokens, outputTokens, costUsd, latencyMs },
    };
  }

  async generateText(req: TextLLMRequest): Promise<{ text: string; usage: LLMUsage }> {
    const parts: Array<Record<string, unknown>> = [{ text: req.user }];
    if (req.images) {
      for (const img of req.images) {
        parts.push({
          inlineData: {
            mimeType: "image/png",
            data: img.toString("base64"),
          },
        });
      }
    }

    return this.callApi({
      model: req.model,
      system: req.system,
      contents: [{ role: "user", parts }],
      temperature: req.temperature ?? 0.2,
      maxOutputTokens: req.maxOutputTokens ?? 4096,
      jsonMode: false,
    });
  }

  async generateStructured<T extends z.ZodTypeAny>(
    req: StructuredLLMRequest<T>
  ): Promise<{ parsed: z.infer<T>; usage: LLMUsage; rawText: string }> {
    const systemPrompt = req.schemaDescription
      ? `${req.system}\n\nReturn ONLY a valid JSON object matching this specification:\n${req.schemaDescription}`
      : `${req.system}\n\nReturn ONLY a valid JSON object matching the required output schema.`;

    const initialParts: Array<Record<string, unknown>> = [{ text: req.user }];
    if (req.images) {
      for (const img of req.images) {
        initialParts.push({
          inlineData: {
            mimeType: "image/png",
            data: img.toString("base64"),
          },
        });
      }
    }

    const contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> = [
      { role: "user", parts: initialParts },
    ];

    const totalUsage: LLMUsage = {
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs: 0,
    };

    for (let attempt = 0; attempt < 3; attempt++) {
      const resp = await this.callApi({
        model: req.model,
        system: systemPrompt,
        contents,
        temperature: req.temperature ?? 0.2,
        maxOutputTokens: req.maxOutputTokens ?? 4096,
        jsonMode: true,
      });

      totalUsage.inputTokens += resp.usage.inputTokens;
      totalUsage.outputTokens += resp.usage.outputTokens;
      totalUsage.costUsd = Number((totalUsage.costUsd + resp.usage.costUsd).toFixed(6));
      totalUsage.latencyMs += resp.usage.latencyMs;

      const cleaned = stripJsonFence(resp.text);
      try {
        const obj = JSON.parse(cleaned);
        const parsed = req.schema.parse(obj);
        return { parsed, usage: totalUsage, rawText: cleaned };
      } catch (err) {
        const errorDetail =
          err instanceof z.ZodError
            ? JSON.stringify(err.issues.slice(0, 5))
            : err instanceof Error
              ? err.message
              : String(err);

        contents.push({ role: "model", parts: [{ text: resp.text }] });
        contents.push({
          role: "user",
          parts: [
            {
              text: `Invalid JSON for the schema: ${errorDetail}. Return corrected JSON only.`,
            },
          ],
        });
      }
    }

    throw new Error("LLM output failed schema validation after 3 attempts");
  }
}
