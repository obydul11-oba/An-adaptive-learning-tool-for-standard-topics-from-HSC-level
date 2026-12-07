import { createApp } from "./app.js";
import { connectDb, disconnectDb } from "./config/db.js";
import { env } from "./config/env.js";
import { logger } from "./core/logger.js";
import { seedService } from "./services/seed.service.js";
import { storageService } from "./services/storage.service.js";

async function bootstrap() {
  await storageService.ensureBaseDirs();
  await connectDb();

  if (env.AUTO_SEED_SUBJECTS) {
    await seedService.seedDefaultSubjects();
    logger.info("Default NCTB HSC subjects verified/seeded");
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, "API server listening");
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Shutting down API server");

    const forceTimer = setTimeout(() => {
      logger.warn("Forced API shutdown after timeout");
      process.exit(1);
    }, 10000);
    forceTimer.unref();

    server.close(async () => {
      clearTimeout(forceTimer);
      await disconnectDb().catch(() => undefined);
      process.exit(0);
    });
    server.closeIdleConnections?.();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

bootstrap().catch((err) => {
  logger.error({ err }, "Failed to start API server");
  process.exit(1);
});
