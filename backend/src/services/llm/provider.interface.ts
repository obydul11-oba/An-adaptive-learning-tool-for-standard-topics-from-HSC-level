import { z } from "zod";

export interface LLMUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
}

export interface StructuredLLMRequest<T extends z.ZodTypeAny> {
  system: string;
  user: string;
  schema: T;
  schemaDescription?: string;
  model: string;
  temperature?: number;
  maxOutputTokens?: number;
  images?: Buffer[];
}

export interface TextLLMRequest {
  system: string;
  user: string;
  model: string;
  temperature?: number;
  maxOutputTokens?: number;
  images?: Buffer[];
}

export class LlmTransientError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number
  ) {
    super(message);
    this.name = "LlmTransientError";
  }
}

export interface LLMProvider {
  readonly providerName: string;
  generateStructured<T extends z.ZodTypeAny>(
    req: StructuredLLMRequest<T>
  ): Promise<{ parsed: z.infer<T>; usage: LLMUsage; rawText: string }>;
  generateText(req: TextLLMRequest): Promise<{ text: string; usage: LLMUsage }>;
}
