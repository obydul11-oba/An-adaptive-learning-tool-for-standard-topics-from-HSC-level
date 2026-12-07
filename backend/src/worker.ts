import os from "node:os";
import { connectDb, disconnectDb } from "./config/db.js";
import { env } from "./config/env.js";
import { logger } from "./core/logger.js";
import { documentService } from "./services/document.service.js";
import { jobService } from "./services/job.service.js";
import { modelRouter } from "./services/llm/router.service.js";
import { seedService } from "./services/seed.service.js";
import { storageService } from "./services/storage.service.js";

const WORKER_ID = `${os.hostname()}-${process.pid}`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function processSingleJob(workerId: string = WORKER_ID): Promise<boolean> {
  const job = await jobService.claimNextJob(workerId);
  if (!job) return false;

  const jobId = String(job._id);
  const docId = String(job.documentId);
  logger.info({ workerId, jobId, docId, attempts: job.attempts }, "Claimed processing job");

  const heartbeatTimer = setInterval(() => {
    void jobService.sendHeartbeat(jobId, workerId).catch((err) => {
      logger.warn({ err, jobId }, "Failed to send job heartbeat");
    });
  }, env.WORKER_HEARTBEAT_INTERVAL_MS);

  try {
    await jobService.executePhase1Pipeline(job);
    logger.info({ workerId, jobId, docId }, "Finished processing job");
  } catch (err) {
    logger.error({ err, workerId, jobId, docId }, "Processing job failed");
    await jobService.failJob(jobId, docId, err);
  } finally {
    clearInterval(heartbeatTimer);
  }

  return true;
}

export async function runWorkerLoop(options: { once?: boolean } = {}): Promise<void> {
  let stopping = false;
  const onSignal = (signal: string) => {
    logger.info({ signal, workerId: WORKER_ID }, "Received shutdown signal; finishing active job");
    stopping = true;
  };

  process.on("SIGTERM", () => onSignal("SIGTERM"));
  process.on("SIGINT", () => onSignal("SIGINT"));

  if (!modelRouter.hasConfiguredProvider()) {
    logger.warn(
      "No live LLM provider configured (set GEMINI_API_KEY); jobs will stop after PDF extraction"
    );
  }

  let purgeTimer: NodeJS.Timeout | null = null;
  if (!options.once) {
    const runPurge = async () => {
      try {
        const res = await documentService.purgeExpiredDocuments(env.SOFT_DELETE_RETENTION_DAYS);
        if (res.purged > 0) {
          logger.info({ purged: res.purged }, "Background purge removed expired soft-deleted docs");
        }
      } catch (err) {
        logger.warn({ err }, "Background expired-document purge failed");
      }
    };
    void runPurge();
    purgeTimer = setInterval(() => void runPurge(), env.PURGE_INTERVAL_MS);
    purgeTimer.unref();
  }

  logger.info({ workerId: WORKER_ID, once: Boolean(options.once) }, "Worker started");

  while (!stopping) {
    const processed = await processSingleJob(WORKER_ID);
    if (!processed) {
      if (options.once) break;
      await sleep(env.WORKER_POLL_INTERVAL_MS);
    }
  }

  if (purgeTimer) clearInterval(purgeTimer);
  logger.info({ workerId: WORKER_ID }, "Worker stopped");
}

const isDirectRun =
  process.argv[1]?.endsWith("worker.ts") || process.argv[1]?.endsWith("worker.js");

if (isDirectRun) {
  const once = process.argv.includes("--once");
  (async () => {
    await storageService.ensureBaseDirs();
    await connectDb();
    if (env.AUTO_SEED_SUBJECTS) {
      await seedService.seedDefaultSubjects();
    }
    await runWorkerLoop({ once });
    await disconnectDb();
  })().catch(async (err) => {
    logger.error({ err }, "Worker crashed");
    await disconnectDb().catch(() => undefined);
    process.exit(1);
  });
}
