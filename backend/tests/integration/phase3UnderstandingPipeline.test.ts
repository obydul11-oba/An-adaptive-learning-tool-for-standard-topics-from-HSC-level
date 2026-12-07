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
import { retrievalService } from "../../src/services/retrieval.service.js";
import { storageService } from "../../src/services/storage.service.js";
import { processSingleJob } from "../../src/worker.js";

function makeChapterPdf(pagesText: string[]): Buffer {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font("Helvetica"));

  pagesText.forEach((text, i) => {
    const resources = doc.newDictionary();
    const fonts = doc.newDictionary();
    fonts.put("F1", font);
    resources.put("Font", fonts);

    const safeText = text.replace(/[()\\]/g, "");
    const stream = `BT\n/F1 14 Tf\n72 780 Td\n(HSC Physics Chapter 2) Tj\n0 -60 Td\n(${safeText}) Tj\n0 -665 Td\n(${i + 1}) Tj\nET\n`;
    const page = doc.addPage([0, 0, 595, 842], 0, resources, stream);
    doc.insertPage(-1, page);
  });

  return Buffer.from(doc.saveToBuffer("compress").asUint8Array());
}

describe("Phase 3 End-to-End Understanding, Chunking, Retrieval & Budget Guard", () => {
  let replSet: MongoMemoryReplSet;
  const app = createApp();
  const testStorageDir = path.resolve("./storage-phase3-test-" + process.pid);

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    (env as { STORAGE_DIR: string }).STORAGE_DIR = testStorageDir;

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

  it("runs Phase 2 + Phase 3 (outline retry, parallel section detail, DAG cycle break, chunking, retrieval, cascade delete)", async () => {
    let outlineAttempt = 0;
    modelRouter.registerProvider(
      "fake",
      new FakeLLMProvider(({ system, user }) => {
        if (system.includes("chapter outline")) {
          outlineAttempt++;
          // First attempt covers only 1 of 3 pages -> triggers validator feedback retry
          if (outlineAttempt === 1) {
            return {
              chapterTitleBn: "ভেক্টর",
              topics: [
                { key: "2.1", titleBn: "স্কেলার ও ভেক্টর রাশি", printedStart: "1", printedEnd: "1" },
              ],
            };
          }
          expect(user).toContain("PREVIOUS ATTEMPT FAILED VALIDATION");
          return {
            chapterTitleBn: "ভেক্টর",
            chapterTitleEn: "Vectors",
            topics: [
              { key: "2.1", titleBn: "স্কেলার ও ভেক্টর রাশি", printedStart: "1", printedEnd: "1" },
              { key: "2.2", titleBn: "ভেক্টর যোগের সামান্তরিক সূত্র", printedStart: "2", printedEnd: "3" },
            ],
          };
        }

        if (system.includes("Analyze ONE section")) {
          if (user.includes("Topic Key: 2.1")) {
            return {
              topicKey: "2.1",
              summaryBn: "যে ভৌত রাশির কেবল মান আছে তাকে স্কেলার এবং মান ও দিক উভয়ই থাকলে ভেক্টর বলে।",
              subtopics: [],
              items: [
                {
                  itemType: "DEFINITION",
                  titleBn: "ভেক্টর রাশি",
                  contentBn: "যে ভৌত রাশি সম্পূর্ণরূপে প্রকাশের জন্য মান ও দিক উভয়ের প্রয়োজন হয় তাকে ভেক্টর রাশি বলে।",
                  latex: null,
                  confidence: "HIGH",
                  printedPage: "1",
                },
              ],
              mentions: [],
            };
          }
          return {
            topicKey: "2.2",
            summaryBn: "সামান্তরিকের দুটি সন্নিহিত বাহু দ্বারা দুটি ভেক্টর নির্দেশ করলে কর্ণ লব্ধি নির্দেশ করে।",
            subtopics: [],
            items: [
              {
                itemType: "LAW",
                titleBn: "ভেক্টর যোগের সামান্তরিক সূত্র",
                contentBn: "লব্ধির মান R নির্ণয়ের সূত্র।",
                latex: "R = \\sqrt{P^2 + Q^2 + 2PQ\\cos\\alpha}",
                confidence: "HIGH",
                printedPage: "2",
              },
            ],
            mentions: ["ভেক্টর রাশি"],
          };
        }

        if (system.includes("cognitive and conceptual difficulty")) {
          return {
            topics: [
              {
                topicKey: "2.1",
                abstraction: 2,
                reasoning: 2,
                derivationDepth: 0,
                exerciseItemCount: 2,
                justification: "Introductory scalar and vector definitions.",
              },
              {
                topicKey: "2.2",
                abstraction: 3,
                reasoning: 4,
                derivationDepth: 2,
                exerciseItemCount: 4,
                justification: "Parallelogram law involves multi-step vector derivation.",
              },
            ],
          };
        }

        if (system.includes("Write practice items matching the requested QUOTA")) {
          const is21 = user.includes("Topic Key: 2.1");
          return {
            items: [
              {
                qtype: "SHORT",
                level: 1,
                questionBn: is21 ? "ভেক্টর রাশি কাকে বলে?" : "ভেক্টর যোগের সামান্তরিক সূত্র কী?",
                solution: {
                  shortAnswerBn: is21
                    ? "মান ও দিক উভয়ই আছে এমন রাশিকে ভেক্টর রাশি বলে।"
                    : "সামান্তরিকের কর্ণ দুটি সন্নিহিত বাহুর ভেক্টরের লব্ধি নির্দেশ করে।",
                  steps: [],
                  textbookReference: { printedPages: [is21 ? "1" : "2"], pdfIndices: [is21 ? 0 : 1], supportingQuote: null },
                },
                source: {
                  printedPages: [is21 ? "1" : "2"],
                  pdfIndices: [is21 ? 0 : 1],
                  supportingQuote: is21
                    ? "Vector quantities have both magnitude and direction"
                    : "Parallelogram law of vector addition computes resultant magnitude",
                },
              },
            ],
          };
        }

        if (system.includes("strict curriculum reviewer")) {
          const is21 = user.includes("ভেক্টর রাশি");
          return {
            supported: true,
            supportingQuote: is21
              ? "Vector quantities have both magnitude and direction."
              : "Parallelogram law of vector addition computes resultant magnitude R and direction theta.",
            answerMatchesQuestion: true,
            scientificCorrectness: true,
            scientificIssues: [],
            unsupportedClaims: [],
            levelFit: true,
            suggestedLevel: 1,
            bengaliQualityScore: 5,
            bengaliIssues: [],
            ambiguous: false,
            reason: "Grounded.",
          };
        }

        // Pass C: reconciliation (includes an intentional weak back-edge cycle 2.1 -> 2.2)
        return {
          chapterTitleBn: "ভেক্টর",
          overviewBn: "এই অধ্যায়ে স্কেলার, ভেক্টর এবং ভেক্টর যোগের সামান্তরিক সূত্র আলোচনা করা হয়েছে।",
          duplicateKeysToMerge: [],
          dependencies: [
            {
              topicKey: "2.2",
              requiresKey: "2.1",
              kind: "PREREQUISITE",
              rationale: "লব্ধি বুঝতে ভেক্টর রাশির সংজ্ঞা জানা প্রয়োজন।",
              evidencePages: ["1", "2"],
            },
            {
              topicKey: "2.1",
              requiresKey: "2.2",
              kind: "PREREQUISITE",
              rationale: "weak",
              evidencePages: [],
            },
          ],
        };
      })
    );

    const reg = await request(app).post("/api/v1/auth/register").send({
      email: "phase3@example.com",
      password: "StrongPassword1!",
      displayName: "তানভীর",
    });
    const token = reg.body.accessToken as string;

    const pdfBuf = makeChapterPdf([
      "Scalar quantities have magnitude only. Vector quantities have both magnitude and direction.",
      "Parallelogram law of vector addition computes resultant magnitude R and direction theta.",
      "Special cases when angle alpha is zero or ninety degrees between two vectors P and Q.",
    ]);

    const upload = await request(app)
      .post("/api/v1/documents/upload")
      .set("Authorization", `Bearer ${token}`)
      .field("subjectCode", "physics")
      .attach("file", pdfBuf, "vectors.pdf");
    expect(upload.status).toBe(202);
    const docId = upload.body.documentId as string;

    const processed = await processSingleJob("phase3-worker");
    expect(processed).toBe(true);
    expect(outlineAttempt).toBe(2);

    // Chapter structure endpoint (includes Phase 4 positive tiers + rank/budgets, never raw complexity)
    const chapterRes = await request(app)
      .get(`/api/v1/documents/${docId}/chapter`)
      .set("Authorization", `Bearer ${token}`);
    expect(chapterRes.status).toBe(200);
    expect(chapterRes.body.chapter.titleBn).toBe("ভেক্টর");
    expect(chapterRes.body.topics).toHaveLength(2);
    expect(chapterRes.body.topics[0].priorityRank).toBe(1);
    expect(chapterRes.body.topics[0].questionBudget).toBeGreaterThanOrEqual(3);
    expect(["CORE", "STANDARD", "ADVANCED"]).toContain(chapterRes.body.topics[0].practiceTier);
    expect(chapterRes.body.topics[0].complexityScore).toBeUndefined();
    expect(chapterRes.body.topics[0].complexityLevel).toBeUndefined();
    expect(chapterRes.body.dependencies).toHaveLength(1); // cycle broken deterministically
    expect(chapterRes.body.knowledgeItemsCount).toBe(2);
    expect(chapterRes.body.chunksCount).toBeGreaterThanOrEqual(2);

    // Agent runs logged for Pass A (2), Pass B (2), Pass C (1), Prioritization (1), Generation (2), Judge (2) = 10 runs
    expect(await AgentRunModel.countDocuments({ documentId: docId })).toBe(10);

    // Scoped lexical retrieval finds supporting chunks
    const hits = await retrievalService.searchSupportingChunks({
      documentId: docId,
      query: "ভেক্টর যোগের সামান্তরিক সূত্র R",
      topK: 3,
    });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.textDisplay).toContain("সামান্তরিক");

    // Delete document cascades across all Phase 2 & Phase 3 collections
    const del = await request(app)
      .delete(`/api/v1/documents/${docId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(del.status).toBe(204);
    expect(await ChapterModel.countDocuments({ documentId: docId })).toBe(0);
    expect(await ContentChunkModel.countDocuments({ documentId: docId })).toBe(0);
  });

  it("stops LLM calls and marks PARTIALLY_COMPLETED when document budget is exceeded", async () => {
    modelRouter.registerProvider(
      "fake",
      new FakeLLMProvider(() => ({
        chapterTitleBn: "টেস্ট",
        topics: [
          { key: "1.1", titleBn: "টপিক ১", printedStart: "1", printedEnd: "1" },
          { key: "1.2", titleBn: "টপিক ২", printedStart: "2", printedEnd: "2" },
        ],
      }))
    );

    const reg = await request(app).post("/api/v1/auth/register").send({
      email: "budget@example.com",
      password: "StrongPassword1!",
      displayName: "বাজেট টেস্ট",
    });
    const token = reg.body.accessToken as string;

    const upload = await request(app)
      .post("/api/v1/documents/upload")
      .set("Authorization", `Bearer ${token}`)
      .field("subjectCode", "physics")
      .attach("file", makeChapterPdf(["Page one content", "Page two content"]), "budget.pdf");
    const jobId = upload.body.jobId as string;

    // Simulate already-spent cost >= maxCostUsd before worker runs Understanding
    await ProcessingJobModel.updateOne({ _id: jobId }, { $set: { costUsd: 5.5 } });

    await processSingleJob("budget-worker");

    const jobPoll = await request(app)
      .get(`/api/v1/jobs/${jobId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(jobPoll.status).toBe(200);
    expect(jobPoll.body.status).toBe("PARTIALLY_COMPLETED");
  });
});
