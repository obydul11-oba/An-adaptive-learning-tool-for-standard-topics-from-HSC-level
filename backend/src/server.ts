import http from "node:http";
import { createApp } from "./app.js";
import { connectDb, disconnectDb } from "./config/db.js";
import { env } from "./config/env.js";
import { logger } from "./core/logger.js";
import { seedService } from "./services/seed.service.js";
import { storageService } from "./services/storage.service.js";

export async function startApiServer(options: { skipInit?: boolean } = {}): Promise<http.Server> {
  if (!options.skipInit) {
    await storageService.ensureBaseDirs();
    await connectDb();

    if (env.AUTO_SEED_SUBJECTS) {
      await seedService.seedDefaultSubjects();
      logger.info("Default NCTB HSC subjects verified/seeded");
    }
  }

  const app = createApp();
  const server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(env.PORT, () => {
      logger.info({ port: env.PORT, env: env.NODE_ENV }, "API server listening");
      resolve(srv);
    });
  });

  return server;
}

export function closeHttpServer(server: http.Server, timeoutMs = 10000): Promise<void> {
  return new Promise((resolve) => {
    const forceTimer = setTimeout(() => {
      logger.warn("Forced HTTP server close after timeout");
      resolve();
    }, timeoutMs);
    forceTimer.unref();

    server.close(() => {
      clearTimeout(forceTimer);
      resolve();
    });
    server.closeIdleConnections?.();
  });
}

const isDirectRun =
  process.argv[1]?.endsWith("server.ts") || process.argv[1]?.endsWith("server.js");

if (isDirectRun) {
  startApiServer()
    .then((server) => {
      let shuttingDown = false;
      const shutdown = (signal: string) => {
        if (shuttingDown) return;
        shuttingDown = true;
        logger.info({ signal }, "Shutting down API server");
        void closeHttpServer(server)
          .then(() => disconnectDb().catch(() => undefined))
          .finally(() => process.exit(0));
      };
      process.on("SIGTERM", () => shutdown("SIGTERM"));
      process.on("SIGINT", () => shutdown("SIGINT"));
    })
    .catch((err) => {
      logger.error({ err }, "Failed to start API server");
      process.exit(1);
    });
}
