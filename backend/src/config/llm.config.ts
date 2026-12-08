export type LlmRole =
  | "understanding"
  | "prioritization"
  | "generation"
  | "judge"
  | "blind_solver"
  | "language_repair"
  | "vision_ocr";

export interface RoleModelSpec {
  provider: "gemini" | "fake";
  model: string;
  temperature: number;
  maxOutputTokens: number;
  maxConcurrency: number;
}

export interface TokenPriceSpec {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

export const DEFAULT_LLM_ROLES: Record<LlmRole, RoleModelSpec> = {
  understanding: {
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    temperature: 0.1,
    maxOutputTokens: 8192,
    maxConcurrency: 3,
  },
  prioritization: {
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    temperature: 0.0,
    maxOutputTokens: 4096,
    maxConcurrency: 2,
  },
  generation: {
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    temperature: 0.5,
    maxOutputTokens: 8192,
    maxConcurrency: 4,
  },
  judge: {
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    temperature: 0.0,
    maxOutputTokens: 4096,
    maxConcurrency: 3,
  },
  blind_solver: {
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    temperature: 0.0,
    maxOutputTokens: 4096,
    maxConcurrency: 3,
  },
  language_repair: {
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    temperature: 0.2,
    maxOutputTokens: 4096,
    maxConcurrency: 3,
  },
  vision_ocr: {
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    temperature: 0.0,
    maxOutputTokens: 4096,
    maxConcurrency: 3,
  },
};

export const FALLBACK_MODELS: Partial<Record<LlmRole, Array<{ provider: "gemini"; model: string }>>> = {
  generation: [
    { provider: "gemini", model: "gemini-3.5-flash" },
    { provider: "gemini", model: "gemini-flash-latest" },
  ],
  understanding: [
    { provider: "gemini", model: "gemini-3.5-flash" },
    { provider: "gemini", model: "gemini-flash-latest" },
  ],
  judge: [{ provider: "gemini", model: "gemini-3.5-flash" }],
  blind_solver: [{ provider: "gemini", model: "gemini-3.5-flash" }],
};

// Reference metered rates; update to match current provider invoice/pricing page (§26.2)
export const PRICE_PER_MILLION_TOKENS: Record<string, TokenPriceSpec> = {
  "gemini-3.5-flash-lite": { inputPerMillionUsd: 0.1, outputPerMillionUsd: 0.4 },
  "gemini-3.5-flash": { inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6 },
  "gemini-flash-latest": { inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6 },
  "gemini-3.1-pro-preview": { inputPerMillionUsd: 1.25, outputPerMillionUsd: 10.0 },
  "gemini-2.5-flash": { inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6 },
  "gemini-2.5-pro": { inputPerMillionUsd: 1.25, outputPerMillionUsd: 10.0 },
  "gemini-2.0-flash": { inputPerMillionUsd: 0.1, outputPerMillionUsd: 0.4 },
  "fake-model": { inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
};

export const GLOBAL_LLM_MAX_CONCURRENCY = 6;
