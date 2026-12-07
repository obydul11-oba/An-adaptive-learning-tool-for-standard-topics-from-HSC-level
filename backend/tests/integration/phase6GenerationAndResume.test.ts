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
import { AgentRunModel } from "../../src/models/agentRun.model.js";
import { ChapterModel } from "../../src/models/chapter.model.js";
import { ContentChunkModel } from "../../src/models/contentChunk.model.js";
import { DocumentModel } from "../../src/models/document.model.js";
import { DocumentPageModel } from "../../src/models/documentPage.model.js";
import { KnowledgeItemModel } from "../../src/models/knowledgeItem.model.js";
import { ProcessingJobModel } from "../../src/models/processingJob.model.js";
import { QuestionModel } from "../../src/models/question.model.js";
import { SolutionModel } from "../../src/models/solution.model.js";
import { TopicModel } from "../../src/models/topic.model.js";
import { TopicDependencyModel } from "../../src/models/topicDependency.model.js";
import { VerificationResultModel } from "../../src/models/verificationResult.model.js";
import { UserModel } from "../../src/models/user.model.js";
import { FakeLLMProvider } from "../../src/services/llm/fake.provider.js";
import { modelRouter } from "../../src/services/llm/router.service.js";
import { storageService } from "../../src/services/storage.service.js";
import { processSingleJob } from "../../src/worker.js";

function makePhysicsPdf(): Buffer {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font("Helvetica"));
  const pages = [
    "Topic 1 Force and Newton Second Law. Formula F = m a relates force, mass and acceleration.",
    "Topic 2 Work and Energy. Kinetic energy equals half mass times velocity squared.",
  ];
  pages.forEach((txt, idx) => {
    const resources = doc.newDictionary();
    const fonts = doc.newDictionary();
    fonts.put("F1", font);
    resources.put("Font", fonts);
    const stream = `BT\n/F1 14 Tf\n72 780 Td\n(HSC Physics) Tj\n0 -60 Td\n(${txt}) Tj\n0 -665 Td\n(${idx + 1}) Tj\nET\n`;
    const p = doc.addPage([0, 0, 595, 842], 0, resources, stream);
    doc.insertPage(-1, p);
  });
  return Buffer.from(doc.saveToBuffer("compress").asUint8Array());
}

function registerStandardFakeLlm(opts: {
  triggerRepairOnce?: boolean;
  triggerRegenOnce?: boolean;
  crashOnSecondTopic?: boolean;
}) {
  let genCount = 0;
  let judgeCount = 0;
  let topic2GenCalls = 0;

  modelRouter.registerProvider(
    "fake",
    new FakeLLMProvider(({ system, user }) => {
      if (system.includes("chapter outline")) {
        return {
          chapterTitleBn: "বল ও শক্তি",
          topics: [
            { key: "3.1", titleBn: "নিউটনের দ্বিতীয় সূত্র", printedStart: "1", printedEnd: "1" },
            { key: "3.2", titleBn: "কাজ ও গতিশক্তি", printedStart: "2", printedEnd: "2" },
          ],
        };
      }

      if (system.includes("Analyze ONE section")) {
        const isFirst = user.includes("Topic Key: 3.1");
        return {
          topicKey: isFirst ? "3.1" : "3.2",
          summaryBn: isFirst
            ? "বলের সাথে ভর ও ত্বরণের সম্পর্ক F = ma।"
            : "গতিশীল বস্তুর গতিশক্তি নির্ভর করে ভর ও বেগের ওপর।",
          subtopics: [],
          items: [
            {
              itemType: "FORMULA",
              titleBn: isFirst ? "বলের সূত্র" : "গতিশক্তির সূত্র",
              contentBn: isFirst ? "F = m a" : "E_k = 0.5 m v^2",
              latex: isFirst ? "F = m a" : "E_k = \\frac{1}{2} m v^2",
              confidence: "HIGH",
              printedPage: isFirst ? "1" : "2",
            },
          ],
          mentions: [],
        };
      }

      if (system.includes("Reconcile the analyzed topics")) {
        return {
          chapterTitleBn: "বল ও শক্তি",
          overviewBn: "এই অধ্যায়ে বল এবং গতিশক্তি আলোচনা করা হয়েছে।",
          duplicateKeysToMerge: [],
          dependencies: [
            {
              topicKey: "3.2",
              requiresKey: "3.1",
              kind: "PREREQUISITE",
              rationale: "গতিশক্তি বুঝতে বল ও ত্বরণ জানা জরুরি।",
              evidencePages: ["1", "2"],
            },
          ],
        };
      }

      if (system.includes("cognitive and conceptual difficulty")) {
        return {
          topics: [
            { topicKey: "3.1", abstraction: 2, reasoning: 2, derivationDepth: 1, exerciseItemCount: 3, justification: "মৌলিক বলের সূত্র।" },
            { topicKey: "3.2", abstraction: 3, reasoning: 3, derivationDepth: 2, exerciseItemCount: 3, justification: "গতিশক্তির গাণিতিক প্রয়োগ।" },
          ],
        };
      }

      if (system.includes("You will EDIT or REWRITE a solution")) {
        return {
          action: "REPAIRED",
          shortAnswerBn: "বস্তুটিতে প্রয়োজনীয় বল ১০ N।",
          finalAnswer: "১০ N",
          explanationBn: "নিউটনের দ্বিতীয় সূত্র অনুযায়ী F = m × a = ৫ × ২ = ১০ N।",
          formulasUsed: ["F = m a"],
          steps: [{ titleBn: "সমাধান", bodyBn: "F = ৫ × ২ = ১০ N", latex: "F = m a" }],
        };
      }

      if (system.includes("Write practice items matching the requested QUOTA")) {
        genCount++;
        const isTopic1 = user.includes("Topic Key: 3.1");
        if (!isTopic1) {
          topic2GenCalls++;
          if (opts.crashOnSecondTopic && topic2GenCalls === 1) {
            throw new Error("SIMULATED_WORKER_CRASH");
          }
        }

        // Optional wrong math on first generation to trigger REGENERATE
        if (opts.triggerRegenOnce && genCount === 1) {
          return {
            items: [
              {
                qtype: "NUMERICAL",
                level: 2,
                questionBn: "৫ kg ভরের বস্তুতে ২ m/s² ত্বরণ সৃষ্টি করতে কত বল প্রয়োজন?",
                solution: {
                  shortAnswerBn: "প্রয়োজনীয় বল ৯৯ N।",
                  finalAnswer: "৯৯ N",
                  steps: [{ titleBn: "হিসাব", bodyBn: "F = 99 N", latex: "F = m a" }],
                  formulasUsed: ["F = m a"],
                  textbookReference: { printedPages: ["1"], pdfIndices: [0], supportingQuote: null },
                },
                computation: {
                  given: [
                    { symbol: "m", value: 5, unit: "kg", labelBn: "ভর" },
                    { symbol: "a", value: 2, unit: "m/s^2", labelBn: "ত্বরণ" },
                  ],
                  targetSymbol: "F",
                  targetUnit: "N",
                  expression: "m * a",
                  expectedValue: 99, // intentionally wrong
                },
                source: { printedPages: ["1"], pdfIndices: [0], supportingQuote: "Formula F = m a" },
              },
            ],
          };
        }

        return {
          items: [
            {
              qtype: "NUMERICAL",
              level: 2,
              questionBn: isTopic1
                ? "৫ kg ভরের বস্তুতে ২ m/s² ত্বরণ সৃষ্টি করতে কত বল প্রয়োজন?"
                : "৪ kg ভরের বস্তুর বেগ ৩ m/s হলে গতিশক্তি কত?",
              solution: {
                shortAnswerBn: isTopic1 ? "প্রয়োজনীয় বল ১০ N।" : "গতিশক্তি ১৮ J।",
                finalAnswer: isTopic1 ? "১০ N" : "১৮ J",
                steps: [
                  {
                    titleBn: "সমাধান",
                    bodyBn: isTopic1 ? "F = ১০ N" : "E_k = ১৮ J",
                    latex: isTopic1 ? "F = m a" : "E_k = 0.5 m v^2",
                  },
                ],
                formulasUsed: [isTopic1 ? "F = m a" : "E_k = 0.5 m v^2"],
                textbookReference: {
                  printedPages: [isTopic1 ? "1" : "2"],
                  pdfIndices: [isTopic1 ? 0 : 1],
                  supportingQuote: null,
                },
              },
              computation: isTopic1
                ? {
                    given: [
                      { symbol: "m", value: 5, unit: "kg", labelBn: "ভর" },
                      { symbol: "a", value: 2, unit: "m/s^2", labelBn: "ত্বরণ" },
                    ],
                    targetSymbol: "F",
                    targetUnit: "N",
                    expression: "m * a",
                    expectedValue: 10,
                  }
                : {
                    given: [
                      { symbol: "m", value: 4, unit: "kg", labelBn: "ভর" },
                      { symbol: "v", value: 3, unit: "m/s", labelBn: "বেগ" },
                    ],
                    targetSymbol: "E_k",
                    targetUnit: "J",
                    expression: "0.5 * m * v^2",
                    expectedValue: 18,
                  },
              source: {
                printedPages: [isTopic1 ? "1" : "2"],
                pdfIndices: [isTopic1 ? 0 : 1],
                supportingQuote: isTopic1
                  ? "Formula F = m a relates force, mass and acceleration"
                  : "Kinetic energy equals half mass times velocity squared",
              },
            },
          ],
        };
      }

      if (system.includes("strict curriculum reviewer")) {
        judgeCount++;
        const isFirstTopic = user.includes("৫ kg");
        const quote = isFirstTopic
          ? "Formula F = m a relates force, mass and acceleration."
          : "Kinetic energy equals half mass times velocity squared.";
        const lowQuality = opts.triggerRepairOnce && judgeCount === 1;
        return {
          supported: true,
          supportingQuote: quote,
          answerMatchesQuestion: true,
          scientificCorrectness: true,
          scientificIssues: [],
          unsupportedClaims: [],
          levelFit: true,
          suggestedLevel: 2,
          bengaliQualityScore: lowQuality ? 2 : 5,
          bengaliIssues: lowQuality ? ["বাক্যটি আরও প্রাঞ্জল করা দরকার"] : [],
          ambiguous: false,
          reason: "Verified against textbook text.",
        };
      }

      // Blind re-solve
      const isTopic1 = user.includes("৫ kg");
      return {
        finalAnswerNormalized: isTopic1 ? "10 N" : "18 J",
        numericValue: isTopic1 ? 10 : 18,
        unit: isTopic1 ? "N" : "J",
        selectedOptionIndex: null,
        briefReasoning: "Solved independently from formula.",
      };
    })
  );
}

describe("Phase 6 E2E: Generation, Repair/Regen Loop, Persistence & Kill-Resume", () => {
  let replSet: MongoMemoryReplSet;
  const app = createApp();
  const testStorageDir = path.resolve("./storage-phase6-test-" + process.pid);

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    (env as { STORAGE_DIR: string }).STORAGE_DIR = testStorageDir;
    // Run topics sequentially in this test so topic 1 finishes before topic 2 crash test
    (env as { GRAPH_MAX_CONCURRENCY: number }).GRAPH_MAX_CONCURRENCY = 1;

    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectDb(replSet.getUri());
    await storageService.ensureBaseDirs();
  });

  afterAll(async () => {
    modelRouter.removeProvider("fake");
    await disconnectDb();
    await replSet.stop();
    await fs.rm(testStorageDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    modelRouter.removeProvider("fake");
    await Promise.all([
      UserModel.deleteMany({}),
      DocumentModel.deleteMany({}),
      DocumentPageModel.deleteMany({}),
      ChapterModel.deleteMany({}),
      TopicModel.deleteMany({}),
      TopicDependencyModel.deleteMany({}),
      KnowledgeItemModel.deleteMany({}),
      ContentChunkModel.deleteMany({}),
      QuestionModel.deleteMany({}),
      SolutionModel.deleteMany({}),
      VerificationResultModel.deleteMany({}),
      ProcessingJobModel.deleteMany({}),
      AgentRunModel.deleteMany({}),
    ]);
    await seedDefaultSubjects();
  });

  it("handles regeneration on failed math + repair on soft Bengali quality and persists VERIFIED questions", async () => {
    registerStandardFakeLlm({ triggerRegenOnce: true, triggerRepairOnce: true });

    const reg = await request(app).post("/api/v1/auth/register").send({
      email: "phase6@example.com",
      password: "StrongPassword1!",
      displayName: "সাদিয়া",
    });
    const token = reg.body.accessToken as string;

    const upload = await request(app)
      .post("/api/v1/documents/upload")
      .set("Authorization", `Bearer ${token}`)
      .field("subjectCode", "physics")
      .attach("file", makePhysicsPdf(), "physics_ch3.pdf");
    expect(upload.status).toBe(202);
    const docId = upload.body.documentId as string;
    const jobId = upload.body.jobId as string;

    await processSingleJob("phase6-worker");

    const jobPoll = await request(app)
      .get(`/api/v1/jobs/${jobId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(jobPoll.status).toBe(200);
    expect(jobPoll.body.status).toBe("COMPLETED");
    expect(jobPoll.body.progress.topicsReady).toBe(2);

    const questions = await QuestionModel.find({ documentId: docId }).exec();
    expect(questions).toHaveLength(2);
    expect(questions.every((q) => q.status === "VERIFIED")).toBe(true);

    const solutions = await SolutionModel.find({ documentId: docId, isCurrent: true }).exec();
    expect(solutions).toHaveLength(2);

    const checks = await VerificationResultModel.find({ documentId: docId }).exec();
    expect(checks.some((c) => c.checkName === "OVERALL_DECISION" && c.passed)).toBe(true);
    expect(checks.some((c) => c.checkName === "BLIND_RESOLVE" && c.passed)).toBe(true);
  });

  it("resumes from checkpoint after worker crash mid-fan-out without duplicating topic questions", async () => {
    // 1. First run crashes during topic 2 after topic 1 is checkpointed
    registerStandardFakeLlm({ crashOnSecondTopic: true });

    const reg = await request(app).post("/api/v1/auth/register").send({
      email: "resume@example.com",
      password: "StrongPassword1!",
      displayName: "রাহুল",
    });
    const token = reg.body.accessToken as string;

    const upload = await request(app)
      .post("/api/v1/documents/upload")
      .set("Authorization", `Bearer ${token}`)
      .field("subjectCode", "physics")
      .attach("file", makePhysicsPdf(), "resume.pdf");
    const docId = upload.body.documentId as string;
    const jobId = upload.body.jobId as string;

    await processSingleJob("crashing-worker");

    // Topic 1 was persisted and checkpointed; Topic 2 failed gracefully as FAILED topic outcome
    // Let's simulate an abrupt SIGKILL before job.finish (active status + stale heartbeat + topic 1 in checkpoint)
    const job = await ProcessingJobModel.findById(jobId);
    expect(job).not.toBeNull();
    const cp = job!.checkpointState as { completedTopicIds?: string[]; topicOutcomes?: Array<{ topicId: string }> };
    const topic1Id = cp.completedTopicIds![0]!;

    // Reset checkpoint to only have Topic 1 completed and simulate stale active job
    await ProcessingJobModel.updateOne(
      { _id: jobId },
      {
        $set: {
          status: "GENERATING_QUESTIONS",
          heartbeatAt: new Date(Date.now() - 5 * 60 * 1000),
          "checkpointState.completedTopicIds": [topic1Id],
          "checkpointState.topicOutcomes": [cp.topicOutcomes![0]],
        },
      }
    );
    // Delete any Topic 2 questions if created by graceful catch so only Topic 1 remains before resume
    await QuestionModel.deleteMany({ documentId: docId, topicId: { $ne: topic1Id } });
    expect(await QuestionModel.countDocuments({ documentId: docId })).toBe(1);

    // 2. Recover with healthy LLM provider
    registerStandardFakeLlm({ crashOnSecondTopic: false });
    const resumed = await processSingleJob("recovery-worker");
    expect(resumed).toBe(true);

    const jobAfter = await ProcessingJobModel.findById(jobId);
    expect(jobAfter!.status).toBe("COMPLETED");

    // Exactly 2 questions total (1 for Topic 1 + 1 for Topic 2), ZERO duplicates for Topic 1!
    const finalQuestions = await QuestionModel.find({ documentId: docId }).exec();
    expect(finalQuestions).toHaveLength(2);
  });
});
