import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { Types } from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedDefaultSubjects } from "../../scripts/seedSubjects.js";
import { createApp } from "../../src/app.js";
import { connectDb, disconnectDb } from "../../src/config/db.js";
import { env } from "../../src/config/env.js";
import { hashPassword } from "../../src/core/password.js";
import { AgentRunModel } from "../../src/models/agentRun.model.js";
import { ChapterModel } from "../../src/models/chapter.model.js";
import { DocumentModel } from "../../src/models/document.model.js";
import { KnowledgeItemModel } from "../../src/models/knowledgeItem.model.js";
import { ProcessingJobModel } from "../../src/models/processingJob.model.js";
import { QuestionModel } from "../../src/models/question.model.js";
import { SolutionModel } from "../../src/models/solution.model.js";
import { StudentAttemptModel } from "../../src/models/studentAttempt.model.js";
import { StudentMasteryModel } from "../../src/models/studentMastery.model.js";
import { SubjectModel } from "../../src/models/subject.model.js";
import { TopicModel } from "../../src/models/topic.model.js";
import { TopicDependencyModel } from "../../src/models/topicDependency.model.js";
import { UserModel } from "../../src/models/user.model.js";
import { VerificationResultModel } from "../../src/models/verificationResult.model.js";
import { questionRepository } from "../../src/repositories/question.repository.js";
import { storageService } from "../../src/services/storage.service.js";

describe("Phase 7: Student Learning, Progress, IDOR & Admin Review APIs", () => {
  let replSet: MongoMemoryReplSet;
  const app = createApp();
  const testStorageDir = path.resolve("./storage-phase7-test-" + process.pid);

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
      ChapterModel.deleteMany({}),
      TopicModel.deleteMany({}),
      TopicDependencyModel.deleteMany({}),
      KnowledgeItemModel.deleteMany({}),
      QuestionModel.deleteMany({}),
      SolutionModel.deleteMany({}),
      VerificationResultModel.deleteMany({}),
      ProcessingJobModel.deleteMany({}),
      AgentRunModel.deleteMany({}),
      StudentAttemptModel.deleteMany({}),
      StudentMasteryModel.deleteMany({}),
    ]);
    await seedDefaultSubjects();
  });

  it("serves student learning flow, enforces DTO hygiene & IDOR 404, grades attempts, and supports admin review versioning", async () => {
    // 1. Create student A, student B, and admin
    const studentAReg = await request(app).post("/api/v1/auth/register").send({
      email: "student-a@example.com",
      password: "StrongPassword1!",
      displayName: "শিক্ষার্থী এ",
    });
    const tokenA = studentAReg.body.accessToken as string;
    const userAId = new Types.ObjectId(studentAReg.body.user.id as string);

    const studentBReg = await request(app).post("/api/v1/auth/register").send({
      email: "student-b@example.com",
      password: "StrongPassword2!",
      displayName: "শিক্ষার্থী বি",
    });
    const tokenB = studentBReg.body.accessToken as string;

    await UserModel.create({
      email: "admin@example.com",
      passwordHash: await hashPassword("AdminPass123!"),
      displayName: "অ্যাডমিন",
      role: "ADMIN",
      isActive: true,
      dailyUploadQuota: 50,
    });
    const adminLogin = await request(app).post("/api/v1/auth/login").send({
      email: "admin@example.com",
      password: "AdminPass123!",
    });
    const adminToken = adminLogin.body.accessToken as string;

    // 2. Seed analyzed chapter, topics, knowledge, and verified + needs_review questions for Student A
    const physics = await SubjectModel.findOne({ code: "physics" });
    const doc = await DocumentModel.create({
      userId: userAId,
      subjectId: physics!._id,
      subjectCode: "physics",
      title: "গতি",
      originalFilename: "motion.pdf",
      storagePath: "uploads/test/motion.pdf",
      fileSha256: "a".repeat(64),
      fileSizeBytes: 1024,
      pageCount: 5,
      status: "COMPLETED",
      statusMessageBn: "সম্পন্ন",
    });
    const job = await ProcessingJobModel.create({
      documentId: doc._id,
      userId: userAId,
      status: "COMPLETED",
      stage: "finalize",
      config: {},
      costUsd: 0.012,
    });

    const chapter = await ChapterModel.create({
      documentId: doc._id,
      subjectId: physics!._id,
      titleBn: "গতি",
      overviewBn: "এই অধ্যায়ে সরণ, বেগ এবং ত্বরণ আলোচনা করা হয়েছে।",
      analysisVersion: 1,
      pageStart: 0,
      pageEnd: 4,
    });

    const topic1 = await TopicModel.create({
      chapterId: chapter._id,
      key: "2.1",
      titleBn: "বেগ ও ত্বরণ",
      summaryBn: "বেগের পরিবর্তনের হারকে ত্বরণ বলে।",
      position: 0,
      pageStart: 0,
      pageEnd: 2,
      printedStart: "১০",
      printedEnd: "১২",
      complexityScore: 0.25,
      complexityLevel: 1,
      complexityFeatures: { F1: 0.2 },
      importanceScore: 0.85,
      isEssential: true,
      priorityRank: 1,
      questionBudget: 5,
      pipelineStage: "READY",
      analysisVersion: 1,
    });

    await KnowledgeItemModel.create({
      chapterId: chapter._id,
      topicId: topic1._id,
      itemType: "FORMULA",
      titleBn: "ত্বরণের সূত্র",
      contentBn: "a = (v - u) / t",
      latex: "a = \\frac{v - u}{t}",
      confidence: "HIGH",
      sourcePages: { printedPages: ["১১"], pdfIndices: [1] },
    });

    const { question: mcqQ } = await questionRepository.persistVerifiedItem({
      documentId: doc._id as Types.ObjectId,
      chapterId: chapter._id as Types.ObjectId,
      topicId: topic1._id as Types.ObjectId,
      questionGroupId: crypto.randomUUID(),
      version: 1,
      item: {
        qtype: "MCQ",
        level: 1,
        subtopicKey: null,
        questionBn: "ত্বরণের এসআই একক কোনটি?",
        optionsBn: ["m/s", "m/s²", "kg", "N"],
        correctOption: 1,
        cqParts: null,
        solution: {
          shortAnswerBn: "ত্বরণের একক m/s²।",
          steps: [],
          finalAnswer: "m/s²",
          explanationBn: null,
          formulasUsed: [],
          textbookReference: { printedPages: ["১১"], pdfIndices: [1], supportingQuote: null },
        },
        computation: null,
        equation: null,
        source: { printedPages: ["১১"], pdfIndices: [1], supportingQuote: null },
        marks: 1,
      },
      checks: [],
      decision: "APPROVED",
    });

    const { question: numQ } = await questionRepository.persistVerifiedItem({
      documentId: doc._id as Types.ObjectId,
      chapterId: chapter._id as Types.ObjectId,
      topicId: topic1._id as Types.ObjectId,
      questionGroupId: crypto.randomUUID(),
      version: 1,
      item: {
        qtype: "NUMERICAL",
        level: 2,
        subtopicKey: null,
        questionBn: "৫ kg ভরের বস্তুতে ২ m/s² ত্বরণ সৃষ্টি করতে কত বল প্রয়োজন?",
        optionsBn: null,
        correctOption: null,
        cqParts: null,
        solution: {
          shortAnswerBn: "প্রয়োজনীয় বল ১০ N।",
          steps: [{ titleBn: "সূত্র", bodyBn: "F = m a", latex: "F = m a" }],
          finalAnswer: "১০ N",
          explanationBn: null,
          formulasUsed: ["F = m a"],
          textbookReference: { printedPages: ["১২"], pdfIndices: [2], supportingQuote: null },
        },
        computation: {
          given: [
            { symbol: "m", value: 5, unit: "kg", labelBn: "ভর" },
            { symbol: "a", value: 2, unit: "m/s^2", labelBn: "ত্বরণ" },
          ],
          targetSymbol: "F",
          targetUnit: "N",
          expression: "m * a",
          expectedValue: 10,
          significantFigures: 2,
        },
        equation: null,
        source: { printedPages: ["১২"], pdfIndices: [2], supportingQuote: null },
        marks: 2,
      },
      checks: [],
      decision: "APPROVED",
    });

    // Also add one NEEDS_REVIEW question (must NOT appear in student endpoints)
    const { question: flaggedQ } = await questionRepository.persistVerifiedItem({
      documentId: doc._id as Types.ObjectId,
      chapterId: chapter._id as Types.ObjectId,
      topicId: topic1._id as Types.ObjectId,
      questionGroupId: crypto.randomUUID(),
      version: 1,
      item: {
        qtype: "SHORT",
        level: 3,
        subtopicKey: null,
        questionBn: "অযাচাইকৃত একটি জটিল প্রশ্ন।",
        optionsBn: null,
        correctOption: null,
        cqParts: null,
        solution: {
          shortAnswerBn: "অযাচাইকৃত উত্তর।",
          steps: [],
          finalAnswer: null,
          explanationBn: null,
          formulasUsed: [],
          textbookReference: { printedPages: ["১২"], pdfIndices: [2], supportingQuote: null },
        },
        computation: null,
        equation: null,
        source: { printedPages: ["১২"], pdfIndices: [2], supportingQuote: null },
        marks: 2,
      },
      checks: [],
      decision: "NEEDS_REVIEW",
    });

    await AgentRunModel.create({
      jobId: job._id,
      documentId: doc._id,
      topicId: topic1._id,
      agent: "generation",
      node: "generate_items",
      provider: "gemini",
      modelName: "gemini-2.5-pro",
      promptName: "generation_batch",
      promptVersion: "1.0.0",
      attempt: 1,
      inputTokens: 1000,
      outputTokens: 500,
      costUsd: 0.006,
      latencyMs: 1200,
      outcome: "SUCCESS",
      startedAt: new Date(),
      finishedAt: new Date(),
    });

    // 3. Chapter Analysis & Topics (no internal complexity fields leaked!)
    const analysisRes = await request(app)
      .get(`/api/v1/chapters/${String(chapter._id)}/analysis`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(analysisRes.status).toBe(200);
    expect(analysisRes.body.learningTiers.foundationalConcepts).toHaveLength(1);
    expect(analysisRes.body.totals.questions).toBe(2); // only VERIFIED counted
    const serializedAnalysis = JSON.stringify(analysisRes.body);
    expect(serializedAnalysis).not.toContain("complexityScore");
    expect(serializedAnalysis).not.toContain("complexityLevel");
    expect(serializedAnalysis).not.toContain("complexityFeatures");

    const topicsListRes = await request(app)
      .get(`/api/v1/chapters/${String(chapter._id)}/topics`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(topicsListRes.status).toBe(200);
    expect(topicsListRes.body.items[0].practiceTier).toBe("CORE");

    // 4. Topic Detail & Questions (only VERIFIED returned, correctOption stripped!)
    const topicDetail = await request(app)
      .get(`/api/v1/topics/${String(topic1._id)}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(topicDetail.status).toBe(200);
    expect(topicDetail.body.keyConcepts).toHaveLength(1);

    const topicQs = await request(app)
      .get(`/api/v1/topics/${String(topic1._id)}/questions`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(topicQs.status).toBe(200);
    expect(topicQs.body.items).toHaveLength(2);
    expect(JSON.stringify(topicQs.body)).not.toContain("correctOption");
    expect(JSON.stringify(topicQs.body)).not.toContain("অযাচাইকৃত");

    // Student cannot fetch NEEDS_REVIEW question directly
    const hiddenRes = await request(app)
      .get(`/api/v1/questions/${String(flaggedQ._id)}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(hiddenRes.status).toBe(404);

    // 5. IDOR isolation: Student B gets 404 on Student A's resources
    expect(
      (
        await request(app)
          .get(`/api/v1/chapters/${String(chapter._id)}/analysis`)
          .set("Authorization", `Bearer ${tokenB}`)
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/questions/${String(mcqQ._id)}/solution`)
          .set("Authorization", `Bearer ${tokenB}`)
      ).status
    ).toBe(404);

    // 6. Attempt recording & mastery roll-up
    const badMcqAttempt = await request(app)
      .post(`/api/v1/questions/${String(mcqQ._id)}/attempts`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ selectedOption: 9 });
    expect(badMcqAttempt.status).toBe(422);

    const mcqAttempt = await request(app)
      .post(`/api/v1/questions/${String(mcqQ._id)}/attempts`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ selectedOption: 1, timeSpentS: 15 });
    expect(mcqAttempt.status).toBe(201);
    expect(mcqAttempt.body.isCorrect).toBe(true);
    expect(mcqAttempt.body.correctOption).toBe(1);

    const numAttempt = await request(app)
      .post(`/api/v1/questions/${String(numQ._id)}/attempts`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ answerText: "১০ N", viewedSolution: true, timeSpentS: 40 });
    expect(numAttempt.status).toBe(201);
    expect(numAttempt.body.isCorrect).toBe(true);

    const solRes = await request(app)
      .get(`/api/v1/questions/${String(numQ._id)}/solution`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(solRes.status).toBe(200);
    expect(solRes.body.finalAnswer).toBe("১০ N");
    expect(solRes.body.verification.status).toBe("VERIFIED");

    // 7. Student progress endpoint
    const progRes = await request(app)
      .get("/api/v1/students/me/progress")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(progRes.status).toBe(200);
    expect(progRes.body.totals).toEqual({ attempted: 2, correct: 2, accuracy: 1 });
    expect(progRes.body.topics[0].statusBn).toBe("দারুণ অগ্রগতি");

    // 8. Student cannot access Admin endpoints (403)
    expect(
      (
        await request(app)
          .get("/api/v1/admin/review-queue")
          .set("Authorization", `Bearer ${tokenA}`)
      ).status
    ).toBe(403);

    // 9. Student reports MCQ -> enters NEEDS_REVIEW; Admin edits & approves v2
    const reportRes = await request(app)
      .post(`/api/v1/questions/${String(mcqQ._id)}/report`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ reason: "অপশনে একক স্পষ্ট নয়।" });
    expect(reportRes.status).toBe(200);
    expect(reportRes.body.status).toBe("NEEDS_REVIEW");

    const queueRes = await request(app)
      .get("/api/v1/admin/review-queue?status=NEEDS_REVIEW")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.items).toHaveLength(2); // flaggedQ + reported mcqQ
    expect(queueRes.body.items[0].internalLevel).toBeDefined();

    const editRes = await request(app)
      .post(`/api/v1/admin/questions/${String(mcqQ._id)}/review`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        action: "EDIT",
        note: "Updated unit notation",
        editedQuestion: {
          questionBn: "ত্বরণের এসআই (SI) একক কোনটি?",
          shortAnswerBn: "ত্বরণের এসআই একক m/s²।",
        },
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.version).toBe(2);
    expect(editRes.body.status).toBe("VERIFIED");

    const oldAfterEdit = await QuestionModel.findById(mcqQ._id);
    expect(oldAfterEdit!.status).toBe("SUPERSEDED");

    // 10. Admin document run observability
    const runsRes = await request(app)
      .get(`/api/v1/admin/documents/${String(doc._id)}/runs`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(runsRes.status).toBe(200);
    expect(runsRes.body.summary.runsCount).toBe(1);
    expect(runsRes.body.summary.totalCostUsd).toBe(0.006);
    expect(runsRes.body.summary.verifiedQuestionsCount).toBe(2); // numQ + edited mcqQ v2
  });
});
