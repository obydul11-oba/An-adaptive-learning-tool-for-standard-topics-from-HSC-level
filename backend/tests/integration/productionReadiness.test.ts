import { spawn } from "node:child_process";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { Types } from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp, isAllowedCorsOrigin } from "../../src/app.js";
import { connectDb, disconnectDb } from "../../src/config/db.js";
import { env, loadEnv } from "../../src/config/env.js";
import { DocumentModel } from "../../src/models/document.model.js";
import { ProcessingJobModel } from "../../src/models/processingJob.model.js";
import { SubjectModel } from "../../src/models/subject.model.js";
import { UserModel } from "../../src/models/user.model.js";
import { documentService } from "../../src/services/document.service.js";
import { seedService } from "../../src/services/seed.service.js";
import { storageService } from "../../src/services/storage.service.js";

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHealth(url: string, timeoutMs = 10000): Promise<Response> {
  const deadline = Date.now() + timeoutMs;
  let lastErr: unknown;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}: ${String(lastErr)}`);
}

describe("Production Readiness: Env Guardrails, Admin Seed, Purge & Compiled dist/", () => {
  let replSet: MongoMemoryReplSet;
  const app = createApp();
  const testStorageDir = path.resolve("./storage-prod-test-" + process.pid);

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    (env as { STORAGE_DIR: string }).STORAGE_DIR = testStorageDir;

    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectDb(replSet.getUri());
    await storageService.ensureBaseDirs();
  });

  afterAll(async () => {
    await disconnectDb();
    await replSet.stop();
    await fs.rm(testStorageDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      SubjectModel.deleteMany({}),
      DocumentModel.deleteMany({}),
      ProcessingJobModel.deleteMany({}),
    ]);
  });

  it("rejects default dev JWT secrets when NODE_ENV=production and accepts strong secrets", () => {
    expect(() =>
      loadEnv({
        NODE_ENV: "production",
        MONGO_URI: "mongodb://127.0.0.1:27017/app?replicaSet=rs0",
      })
    ).toThrow(/JWT_ACCESS_SECRET|JWT_REFRESH_SECRET/);

    const valid = loadEnv({
      NODE_ENV: "production",
      MONGO_URI: "mongodb://127.0.0.1:27017/app?replicaSet=rs0",
      JWT_ACCESS_SECRET: "prod-access-secret-with-more-than-32-chars-ok!",
      JWT_REFRESH_SECRET: "prod-refresh-secret-with-more-than-32-chars-ok!",
      TRUST_PROXY: "1",
      AUTO_SEED_SUBJECTS: "true",
    });

    expect(valid.TRUST_PROXY).toBe(1);
    expect(valid.AUTO_SEED_SUBJECTS).toBe(true);
  });

  it("seeds admin user, verifies admin login, and purges expired soft-deleted documents", async () => {
    await seedService.seedDefaultSubjects();
    const seeded = await seedService.seedAdminUser({
      email: "admin-live@example.com",
      password: "AdminStrongPassword1!",
      displayName: "সুপার অ্যাডমিন",
    });
    expect(seeded.action).toBe("created");

    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .set("X-Forwarded-For", "203.0.113.10")
      .send({ email: "admin-live@example.com", password: "AdminStrongPassword1!" });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe("ADMIN");

    const queueRes = await request(app)
      .get("/api/v1/admin/review-queue")
      .set("Authorization", `Bearer ${loginRes.body.accessToken as string}`);
    expect(queueRes.status).toBe(200);

    // Create an expired soft-deleted document with stored upload + processed files
    const docId = new Types.ObjectId();
    const subj = await SubjectModel.findOne({ code: "physics" }).exec();
    const storagePath = await storageService.saveUpload(
      seeded.id,
      String(docId),
      Buffer.from("%PDF-1.4\n%%EOF")
    );
    await storageService.saveProcessedAsset(String(docId), "pages/0.png", Buffer.from("png"));

    await DocumentModel.create({
      _id: docId,
      userId: new Types.ObjectId(seeded.id),
      subjectId: subj!._id,
      subjectCode: "physics",
      originalFilename: "old.pdf",
      storagePath,
      fileSha256: "old-sha-" + String(docId),
      fileSizeBytes: 16,
      pageCount: 1,
      status: "COMPLETED",
      deletedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
    });

    const purgeRes = await documentService.purgeExpiredDocuments(7);
    expect(purgeRes.purged).toBe(1);

    const deletedDoc = await DocumentModel.findById(docId).exec();
    expect(deletedDoc).toBeNull();
    await expect(storageService.readBuffer(storagePath)).rejects.toThrow();
  });

  it("boots compiled dist/src/server.js and dist/src/worker.js in NODE_ENV=production with graceful SIGTERM", async () => {
    const serverEntry = path.resolve(process.cwd(), "dist/src/server.js");
    const workerEntry = path.resolve(process.cwd(), "dist/src/worker.js");
    expect(fsSync.existsSync(serverEntry)).toBe(true);
    expect(fsSync.existsSync(workerEntry)).toBe(true);

    const port = await getFreePort();
    const prodEnv = {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(port),
      MONGO_URI: replSet.getUri(),
      STORAGE_DIR: testStorageDir,
      JWT_ACCESS_SECRET: "prod-access-secret-with-more-than-32-chars-ok!",
      JWT_REFRESH_SECRET: "prod-refresh-secret-with-more-than-32-chars-ok!",
      AUTO_SEED_SUBJECTS: "true",
      GEMINI_API_KEY: "",
    };

    const apiProc = spawn(process.execPath, [serverEntry], {
      env: prodEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stderr = "";
    apiProc.stderr.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });

    try {
      const healthRes = await waitForHealth(`http://127.0.0.1:${port}/api/v1/healthz`);
      const healthJson = (await healthRes.json()) as { status: string; db: boolean; storage: boolean };
      expect(healthJson).toEqual({ status: "ok", db: true, storage: true });

      const regRes = await fetch(`http://127.0.0.1:${port}/api/v1/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "smoke-prod@example.com",
          password: "SmokeProdPassword1!",
          displayName: "প্রোড টেস্ট",
        }),
      });
      expect(regRes.status).toBe(201);
      const regJson = (await regRes.json()) as { accessToken: string };

      const subjRes = await fetch(`http://127.0.0.1:${port}/api/v1/subjects`, {
        headers: { Authorization: `Bearer ${regJson.accessToken}` },
      });
      expect(subjRes.status).toBe(200);
      const subjJson = (await subjRes.json()) as { items: Array<{ code: string }> };
      expect(subjJson.items.map((s) => s.code).sort()).toEqual(["chemistry", "physics"]);

      const exitCode = await new Promise<number | null>((resolve) => {
        apiProc.on("close", resolve);
        apiProc.kill("SIGTERM");
      });
      expect(exitCode, `stderr: ${stderr}`).toBe(0);
    } finally {
      if (!apiProc.killed) apiProc.kill("SIGKILL");
    }

    const workerExit = await new Promise<number | null>((resolve) => {
      const workerProc = spawn(process.execPath, [workerEntry, "--once"], {
        env: prodEnv,
        stdio: "ignore",
      });
      workerProc.on("close", resolve);
    });
    expect(workerExit).toBe(0);
  });

  it("supports wildcard Vercel CORS origins and boots combined dist/src/startAll.js cleanly", async () => {
    expect(
      isAllowedCorsOrigin("https://hsc-app-git-main.vercel.app", "https://*.vercel.app")
    ).toBe(true);
    expect(isAllowedCorsOrigin("https://evil.example.com", "https://*.vercel.app")).toBe(false);

    const startAllEntry = path.resolve(process.cwd(), "dist/src/startAll.js");
    expect(fsSync.existsSync(startAllEntry)).toBe(true);

    const port = await getFreePort();
    const prodEnv = {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(port),
      MONGO_URI: replSet.getUri(),
      STORAGE_DIR: testStorageDir,
      JWT_ACCESS_SECRET: "prod-access-secret-with-more-than-32-chars-ok!",
      JWT_REFRESH_SECRET: "prod-refresh-secret-with-more-than-32-chars-ok!",
      CORS_ORIGINS: "https://*.vercel.app,http://localhost:3000",
      AUTO_SEED_SUBJECTS: "true",
      GEMINI_API_KEY: "",
    };

    const combinedProc = spawn(process.execPath, [startAllEntry], {
      env: prodEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stderr = "";
    combinedProc.stderr.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });

    try {
      const healthRes = await waitForHealth(`http://127.0.0.1:${port}/api/v1/healthz`, 12000);
      expect(healthRes.status).toBe(200);

      const corsRes = await fetch(`http://127.0.0.1:${port}/`, {
        headers: { Origin: "https://my-hsc-frontend.vercel.app" },
      });
      expect(corsRes.status).toBe(200);
      expect(corsRes.headers.get("access-control-allow-origin")).toBe(
        "https://my-hsc-frontend.vercel.app"
      );

      const exitCode = await new Promise<number | null>((resolve) => {
        combinedProc.on("close", resolve);
        combinedProc.kill("SIGTERM");
      });
      expect(exitCode, `stderr: ${stderr}`).toBe(0);
    } finally {
      if (!combinedProc.killed) combinedProc.kill("SIGKILL");
    }
  });
});
