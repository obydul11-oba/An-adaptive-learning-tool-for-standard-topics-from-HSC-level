import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8000),
  APP_NAME: z.string().default("bengali-learning-backend"),

  MONGO_URI: z
    .string()
    .min(1)
    .default("mongodb://127.0.0.1:27017/bengali_learning?replicaSet=rs0"),

  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default("dev-access-secret-change-me-min-32-chars!!"),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default("dev-refresh-secret-change-me-min-32-chars!!"),
  JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),

  STORAGE_DIR: z.string().default("./storage"),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(30),
  MAX_PAGES: z.coerce.number().int().positive().default(80),
  DAILY_UPLOAD_QUOTA: z.coerce.number().int().positive().default(10),
  ACTIVE_JOBS_PER_USER: z.coerce.number().int().positive().default(2),

  WORKER_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().positive().default(30000),
  WORKER_STALE_TIMEOUT_MS: z.coerce.number().int().positive().default(180000),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(2000),

  MIN_USABLE_PAGE_RATIO: z.coerce.number().min(0).max(1).default(0.7),
  MAX_REPAIR_ATTEMPTS: z.coerce.number().int().min(0).max(5).default(2),
  MAX_COST_USD_PER_DOC: z.coerce.number().positive().default(5.0),
  GRAPH_MAX_CONCURRENCY: z.coerce.number().int().positive().default(4),

  GEMINI_API_KEY: z.string().optional().default(""),
  CORS_ORIGINS: z.string().optional().default("http://localhost:3000,http://localhost:5173"),
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  AUTO_SEED_SUBJECTS: z
    .string()
    .optional()
    .default("true")
    .transform((v) => v.toLowerCase() !== "false" && v !== "0"),
  SOFT_DELETE_RETENTION_DAYS: z.coerce.number().int().min(1).default(7),
  PURGE_INTERVAL_MS: z.coerce.number().int().min(60000).default(21600000),
})
  .superRefine((val, ctx) => {
    if (val.NODE_ENV === "production") {
      if (
        val.JWT_ACCESS_SECRET.length < 32 ||
        val.JWT_ACCESS_SECRET.startsWith("dev-access-secret")
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["JWT_ACCESS_SECRET"],
          message:
            "Production requires a non-default JWT_ACCESS_SECRET of at least 32 characters",
        });
      }
      if (
        val.JWT_REFRESH_SECRET.length < 32 ||
        val.JWT_REFRESH_SECRET.startsWith("dev-refresh-secret")
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["JWT_REFRESH_SECRET"],
          message:
            "Production requires a non-default JWT_REFRESH_SECRET of at least 32 characters",
        });
      }
    }
  });

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  return EnvSchema.parse(raw);
}

export const env: Env = loadEnv();
