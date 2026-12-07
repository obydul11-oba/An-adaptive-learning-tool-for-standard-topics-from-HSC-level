import fs from "node:fs/promises";
import path from "node:path";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import * as mupdf from "mupdf";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedDefaultSubjects } from "../../scripts/seedSubjects.js";
import { createApp } from "../../src/app.js";
import { connectDb, disconnectDb } from "../../src/config/db.js";
import { env } from "../../src/config/env.js";
import { DocumentModel } from "../../src/models/document.model.js";
import { DocumentPageModel } from "../../src/models/documentPage.model.js";
import { ProcessingJobModel } from "../../src/models/processingJob.model.js";
import { UserModel } from "../../src/models/user.model.js";
import { jobService } from "../../src/services/job.service.js";
import { storageService } from "../../src/services/storage.service.js";
import { processSingleJob } from "../../src/worker.js";

function makeTextPdfBuffer(pagesText: string[]): Buffer {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font("Helvetica"));

  for (const text of pagesText) {
    const resources = doc.newDictionary();
    const fonts = doc.newDictionary();
    fonts.put("F1", font);
    resources.put("Font", fonts);

    const safeText = text.replace(/[()\\]/g, "");
    const stream = safeText
      ? `BT\n/F1 14 Tf\n72 780 Td\n(Physics Textbook Header) Tj\n0 -60 Td\n(${safeText}) Tj\n0 -665 Td\n(1) Tj\nET\n`
      : "";

    const page = doc.addPage([0, 0, 595, 842], 0, resources, stream);
    doc.insertPage(-1, page);
  }

  return Buffer.from(doc.saveToBuffer("compress").asUint8Array());
}

describe("Phase 1 + Phase 2 API, MongoDB & Worker Integration", () => {
  let replSet: MongoMemoryReplSet;
  const app = createApp();
  const testStorageDir = path.resolve("./storage-test-" + process.pid);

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
      DocumentModel.deleteMany({}),
      DocumentPageModel.deleteMany({}),
      ProcessingJobModel.deleteMany({}),
    ]);
    await seedDefaultSubjects();
  });

  it("handles auth lifecycle, upload, dedupe, IDOR 404, Phase 2 PDF extraction, pages endpoint, and cascade delete", async () => {
    // 1. Register user A
    const regA = await request(app).post("/api/v1/auth/register").send({
      email: "rahim@example.com",
      password: "StrongPassword1!",
      displayName: "রহিম",
    });
    expect(regA.status).toBe(201);
    const tokenA = regA.body.accessToken as string;
    const refreshA = regA.body.refreshToken as string;

    // 2. Refresh token rotation & reuse detection
    const refreshed = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: refreshA });
    expect(refreshed.status).toBe(200);

    const reused = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: refreshA });
    expect(reused.status).toBe(401);

    const loginA = await request(app).post("/api/v1/auth/login").send({
      email: "rahim@example.com",
      password: "StrongPassword1!",
    });
    expect(loginA.status).toBe(200);
    const activeTokenA = loginA.body.accessToken as string;

    const meWithOldToken = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(meWithOldToken.status).toBe(401);

    // 3. Subjects endpoint
    const subjectsRes = await request(app)
      .get("/api/v1/subjects")
      .set("Authorization", `Bearer ${activeTokenA}`);
    expect(subjectsRes.status).toBe(200);
    expect(subjectsRes.body.items.map((s: { code: string }) => s.code)).toEqual([
      "chemistry",
      "physics",
    ]);

    // 4. Reject non-PDF upload
    const badUpload = await request(app)
      .post("/api/v1/documents/upload")
      .set("Authorization", `Bearer ${activeTokenA}`)
      .field("subjectCode", "physics")
      .attach("file", Buffer.from("not-a-pdf"), "fake.pdf");
    expect(badUpload.status).toBe(415);
    expect(badUpload.body.error.code).toBe("NOT_A_PDF");

    // 5. Upload valid text-layer PDF
    const pdfBuf = makeTextPdfBuffer([
      "Chapter 1 Physical World and Measurement. Force equals mass times acceleration in classical mechanics.",
      "Chapter 2 Vectors and Scalars. A vector quantity has both magnitude and direction in three dimensional space.",
    ]);
    const uploadRes = await request(app)
      .post("/api/v1/documents/upload")
      .set("Authorization", `Bearer ${activeTokenA}`)
      .field("subjectCode", "physics")
      .field("title", "ভেক্টর")
      .attach("file", pdfBuf, "vector.pdf");
    expect(uploadRes.status).toBe(202);
    const docId = uploadRes.body.documentId as string;
    const jobId = uploadRes.body.jobId as string;

    // 6. Duplicate upload returns 200
    const dupUpload = await request(app)
      .post("/api/v1/documents/upload")
      .set("Authorization", `Bearer ${activeTokenA}`)
      .field("subjectCode", "physics")
      .attach("file", pdfBuf, "vector-copy.pdf");
    expect(dupUpload.status).toBe(200);
    expect(dupUpload.body.duplicate).toBe(true);

    // 7. IDOR check: user B gets 404
    const regB = await request(app).post("/api/v1/auth/register").send({
      email: "karim@example.com",
      password: "StrongPassword2!",
      displayName: "করিম",
    });
    const tokenB = regB.body.accessToken as string;

    expect(
      (await request(app).get(`/api/v1/documents/${docId}`).set("Authorization", `Bearer ${tokenB}`))
        .status
    ).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/documents/${docId}/pages`)
          .set("Authorization", `Bearer ${tokenB}`)
      ).status
    ).toBe(404);

    // 8. Worker runs Phase 2 extraction & quality gate -> COMPLETED
    const ran = await processSingleJob("test-worker-1");
    expect(ran).toBe(true);

    const jobPoll = await request(app)
      .get(`/api/v1/jobs/${jobId}`)
      .set("Authorization", `Bearer ${activeTokenA}`);
    expect(jobPoll.status).toBe(200);
    expect(jobPoll.body.status).toBe("COMPLETED");

    const pagesRes = await request(app)
      .get(`/api/v1/documents/${docId}/pages`)
      .set("Authorization", `Bearer ${activeTokenA}`);
    expect(pagesRes.status).toBe(200);
    expect(pagesRes.body.pages).toHaveLength(2);
    expect(pagesRes.body.pages[0].pageClass).toBe("TEXT_OK");
    expect(pagesRes.body.pages[0].quality).toBe("GOOD");
    expect(pagesRes.body.pages[0].printedLabel).toBe("1");
    expect(pagesRes.body.pages[0].textPreview).toContain("Physical World");
    // Repeated running header across both pages is stripped from body text
    expect(pagesRes.body.pages[0].textPreview).not.toContain("Physics Textbook Header");

    // 9. Delete document cascades to document_pages and jobs
    const delRes = await request(app)
      .delete(`/api/v1/documents/${docId}`)
      .set("Authorization", `Bearer ${activeTokenA}`);
    expect(delRes.status).toBe(204);
    expect(await DocumentPageModel.countDocuments({ documentId: docId })).toBe(0);
  });

  it("flags an empty/unreadable PDF as NEEDS_REVIEW rather than silently completing", async () => {
    const reg = await request(app).post("/api/v1/auth/register").send({
      email: "blank-test@example.com",
      password: "StrongPassword1!",
      displayName: "Blank Test",
    });
    const token = reg.body.accessToken as string;

    const uploadRes = await request(app)
      .post("/api/v1/documents/upload")
      .set("Authorization", `Bearer ${token}`)
      .field("subjectCode", "physics")
      .attach("file", makeTextPdfBuffer(["", ""]), "blank.pdf");
    expect(uploadRes.status).toBe(202);
    const jobId = uploadRes.body.jobId as string;

    await processSingleJob("test-worker-blank");

    const jobPoll = await request(app)
      .get(`/api/v1/jobs/${jobId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(jobPoll.status).toBe(200);
    expect(jobPoll.body.status).toBe("NEEDS_REVIEW");
  });

  it("prevents double-claiming between concurrent workers and reclaims stale jobs", async () => {
    const reg = await request(app).post("/api/v1/auth/register").send({
      email: "worker-test@example.com",
      password: "StrongPassword1!",
      displayName: "Worker Test",
    });
    const token = reg.body.accessToken as string;

    const uploadRes = await request(app)
      .post("/api/v1/documents/upload")
      .set("Authorization", `Bearer ${token}`)
      .field("subjectCode", "chemistry")
      .attach(
        "file",
        makeTextPdfBuffer(["Stoichiometry and Mole Concept in NCTB HSC Chemistry."]),
        "chem.pdf"
      );
    expect(uploadRes.status).toBe(202);
    const jobId = uploadRes.body.jobId as string;

    const [claim1, claim2] = await Promise.all([
      jobService.claimNextJob("worker-A"),
      jobService.claimNextJob("worker-B"),
    ]);

    const claimed = [claim1, claim2].filter(Boolean);
    expect(claimed).toHaveLength(1);
    expect(String(claimed[0]!._id)).toBe(jobId);
    expect(claimed[0]!.attempts).toBe(1);

    await ProcessingJobModel.updateOne(
      { _id: jobId },
      { $set: { heartbeatAt: new Date(Date.now() - 5 * 60 * 1000) } }
    );

    const reclaimed = await jobService.claimNextJob("worker-recovery");
    expect(reclaimed).not.toBeNull();
    expect(String(reclaimed!._id)).toBe(jobId);
    expect(reclaimed!.lockedBy).toBe("worker-recovery");
    expect(reclaimed!.attempts).toBe(2);
  });
});
