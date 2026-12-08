import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { env } from "./config/env.js";
import { logger } from "./core/logger.js";
import { errorHandler, notFoundHandler } from "./middlewares/error.middleware.js";
import { apiRateLimiter } from "./middlewares/rateLimit.middleware.js";
import { v1Router } from "./routes/index.js";

export function isAllowedCorsOrigin(
  origin: string | undefined,
  allowedRaw: string = env.CORS_ORIGINS
): boolean {
  if (!origin) return true;
  const patterns = allowedRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  for (const pattern of patterns) {
    if (pattern === "*" || pattern === origin) return true;
    if (pattern.includes("*")) {
      const escaped: string = pattern
        .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, "[^/]+");
      if (new RegExp(`^${escaped}$`).test(origin)) return true;
    }
  }
  return false;
}

export function createApp() {
  const app = express();
  app.set("trust proxy", env.TRUST_PROXY);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (isAllowedCorsOrigin(origin)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  if (env.NODE_ENV !== "test") {
    app.use(pinoHttp({ logger }));
  }

  app.get("/", (_req, res) => {
    res.status(200).json({
      status: "ok",
      service: env.APP_NAME,
      apiBase: "/api/v1",
      health: "/api/v1/healthz",
    });
  });

  app.use("/api/v1", apiRateLimiter, v1Router);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
