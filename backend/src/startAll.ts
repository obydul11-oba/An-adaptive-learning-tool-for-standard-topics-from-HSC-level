import { connectDb, disconnectDb } from "./config/db.js";
import { env } from "./config/env.js";
import { logger } from "./core/logger.js";
import { closeHttpServer, startApiServer } from "./server.js";
import { seedService } from "./services/seed.service.js";
import { storageService } from "./services/storage.service.js";
import { runWorkerLoop } from "./worker.js";

/**
 * Combined production entrypoint (API + Worker in one container).
 * Ensures upload API and background pipeline share a single local/persistent disk on hosts like Render.
 */
async function bootstrapCombined() {
  await storageService.ensureBaseDirs();
  await connectDb();

  if (env.AUTO_SEED_SUBJECTS) {
    await seedService.seedDefaultSubjects();
    logger.info("Default NCTB HSC subjects verified/seeded");
  }

  const server = await startApiServer({ skipInit: true });
  const workerPromise = runWorkerLoop();

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Shutting down combined API + Worker service");
    void Promise.all([closeHttpServer(server), workerPromise])
      .then(() => disconnectDb().catch(() => undefined))
      .finally(() => process.exit(0));
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

bootstrapCombined().catch(async (err) => {
  logger.error({ err }, "Combined service crashed");
  await disconnectDb().catch(() => undefined);
  process.exit(1);
});
