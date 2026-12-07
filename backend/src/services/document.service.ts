import crypto from "node:crypto";
import { Types } from "mongoose";
import { withTransaction } from "../config/db.js";
import { env } from "../config/env.js";
import { levelToPracticeTier } from "../config/tierLabels.config.js";
import { Errors } from "../core/errors.js";
import { IDocument } from "../models/document.model.js";
import { chapterRepository } from "../repositories/chapter.repository.js";
import { chunkRepository } from "../repositories/chunk.repository.js";
import { documentRepository } from "../repositories/document.repository.js";
import { jobRepository } from "../repositories/job.repository.js";
import { knowledgeRepository } from "../repositories/knowledge.repository.js";
import { pageRepository } from "../repositories/page.repository.js";
import { topicRepository } from "../repositories/topic.repository.js";
import { userRepository } from "../repositories/user.repository.js";
import { RunConfigSchema, TERMINAL_JOB_STATUSES } from "../schemas/enums.js";
import { pdfValidationService } from "./pdfValidation.service.js";
import { storageService } from "./storage.service.js";
import { subjectService } from "./subject.service.js";

export interface UploadDocumentInput {
  userId: string;
  subjectCode: string;
  title?: string;
  originalFilename: string;
  buffer: Buffer;
}

export interface DocumentDto {
  id: string;
  subject: { code: string };
  title: string | null;
  originalFilename: string;
  status: string;
  statusMessageBn: string;
  pageCount: number;
  pageReport: IDocument["qualitySummary"];
  chapterId: string | null;
  createdAt: string;
}

function toDocumentDto(doc: IDocument): DocumentDto {
  return {
    id: String(doc._id),
    subject: { code: doc.subjectCode },
    title: doc.title,
    originalFilename: doc.originalFilename,
    status: doc.status,
    statusMessageBn: doc.statusMessageBn,
    pageCount: doc.pageCount,
    pageReport: doc.qualitySummary,
    chapterId: doc.chapterId ? String(doc.chapterId) : null,
    createdAt: doc.createdAt.toISOString(),
  };
}

export class DocumentService {
  async uploadDocument(input: UploadDocumentInput) {
    // 1. Verify subject exists and user hasn't hit daily upload quota
    const subject = await subjectService.requireActiveSubject(input.subjectCode);
    const user = await userRepository.findById(input.userId);
    if (!user) {
      throw Errors.unauthorized();
    }

    const startOfDayUtc = new Date();
    startOfDayUtc.setUTCHours(0, 0, 0, 0);
    const uploadedToday = await documentRepository.countUploadedSince(
      input.userId,
      startOfDayUtc
    );
    if (uploadedToday >= user.dailyUploadQuota) {
      throw Errors.tooManyRequests(
        "DAILY_UPLOAD_LIMIT",
        "আজকের সর্বোচ্চ আপলোড সীমা পূর্ণ হয়েছে।"
      );
    }

    // 2. Validate PDF buffer safely in isolated subprocess
    const pageCount = await pdfValidationService.validate(input.buffer, env.MAX_PAGES);

    // 3. Per-user SHA-256 deduplication
    const sha256 = crypto.createHash("sha256").update(input.buffer).digest("hex");
    const existing = await documentRepository.findExistingBySha256(input.userId, sha256);
    if (existing) {
      const latestJob = await jobRepository.findLatestByDocumentId(String(existing._id));
      return {
        duplicate: true as const,
        documentId: String(existing._id),
        jobId: latestJob ? String(latestJob._id) : null,
        status: existing.status,
      };
    }

    // 4. Persist file via StorageService under server-generated ObjectId/UUID
    const docObjectId = new Types.ObjectId();
    const docIdStr = String(docObjectId);
    const storagePath = await storageService.saveUpload(input.userId, docIdStr, input.buffer);

    // Fair scheduling priority: lower priority slightly if user already has queued/active jobs
    const pendingJobsCount = await jobRepository.countPendingOrActiveByUser(input.userId);
    const priority = Math.max(10, 100 - pendingJobsCount * 15);

    const runConfig = RunConfigSchema.parse({
      minUsablePageRatio: env.MIN_USABLE_PAGE_RATIO,
      maxRepairAttempts: env.MAX_REPAIR_ATTEMPTS,
      maxCostUsd: env.MAX_COST_USD_PER_DOC,
    });

    // 5. Create Document + ProcessingJob atomically; clean up file on failure
    try {
      const { doc, job } = await withTransaction(async (session) => {
        const createdDoc = await documentRepository.create(
          {
            _id: docObjectId,
            userId: new Types.ObjectId(input.userId),
            subjectId: subject._id as Types.ObjectId,
            subjectCode: subject.code,
            title: input.title ?? null,
            originalFilename: input.originalFilename,
            storagePath,
            fileSha256: sha256,
            fileSizeBytes: input.buffer.length,
            pageCount,
            status: "QUEUED",
            statusMessageBn: "ফাইল গ্রহণ করা হয়েছে, প্রক্রিয়াকরণের সারিতে আছে।",
          },
          session
        );

        const createdJob = await jobRepository.create(
          {
            documentId: docObjectId,
            userId: new Types.ObjectId(input.userId),
            status: "QUEUED",
            stage: "queued",
            config: runConfig,
            priority,
          },
          session
        );

        return { doc: createdDoc, job: createdJob };
      });

      return {
        duplicate: false as const,
        documentId: String(doc._id),
        jobId: String(job._id),
        status: job.status,
        statusUrl: `/api/v1/jobs/${String(job._id)}`,
      };
    } catch (err) {
      await storageService.deleteDocumentFiles(input.userId, docIdStr).catch(() => undefined);
      throw err;
    }
  }

  async listMyDocuments(userId: string, limit: number, cursor?: string) {
    const { items, nextCursor } = await documentRepository.listByUser(userId, limit, cursor);
    return {
      items: items.map(toDocumentDto),
      nextCursor,
    };
  }

  async getDocumentDetail(docId: string, userId: string): Promise<DocumentDto> {
    const doc = await documentRepository.findByIdForUser(docId, userId);
    if (!doc) {
      throw Errors.notFound("DOCUMENT_NOT_FOUND", "ডকুমেন্টটি খুঁজে পাওয়া যায়নি।");
    }
    return toDocumentDto(doc);
  }

  async getDocumentPages(docId: string, userId: string) {
    const doc = await documentRepository.findByIdForUser(docId, userId);
    if (!doc) {
      throw Errors.notFound("DOCUMENT_NOT_FOUND", "ডকুমেন্টটি খুঁজে পাওয়া যায়নি।");
    }
    const pages = await pageRepository.findByDocumentId(docId);
    return {
      documentId: String(doc._id),
      qualitySummary: doc.qualitySummary,
      pages: pages.map((p) => ({
        pdfIndex: p.pdfIndex,
        printedLabel: p.printedLabel,
        pageClass: p.pageClass,
        method: p.method,
        quality: p.quality,
        qualityScore: p.qualityScore,
        ocrConfidence: p.ocrConfidence,
        flags: p.flags,
        headings: p.assets.headings,
        bilingualTerms: p.assets.bilingualTerms,
        tablesCount: p.assets.tables.length,
        figuresCount: p.assets.figureCrops.length,
        formulasCount: p.assets.formulaCrops.length,
        textPreview: p.textDisplay.slice(0, 300),
      })),
    };
  }

  async getDocumentChapterStructure(docId: string, userId: string) {
    const doc = await documentRepository.findByIdForUser(docId, userId);
    if (!doc) {
      throw Errors.notFound("DOCUMENT_NOT_FOUND", "ডকুমেন্টটি খুঁজে পাওয়া যায়নি।");
    }
    const chapter = await chapterRepository.findLatestByDocumentId(docId);
    if (!chapter) {
      throw Errors.notFound("CHAPTER_NOT_READY", "অধ্যায় বিশ্লেষণ এখনো সম্পন্ন হয়নি।");
    }
    const chId = String(chapter._id);
    const [topics, dependencies, knowledgeItems, chunks] = await Promise.all([
      topicRepository.findByChapterId(chId),
      topicRepository.findDependenciesByChapterId(chId),
      knowledgeRepository.findByChapterId(chId),
      chunkRepository.findByDocumentScope(docId),
    ]);

    return {
      chapter: {
        id: chId,
        titleBn: chapter.titleBn,
        titleEn: chapter.titleEn,
        overviewBn: chapter.overviewBn,
        analysisVersion: chapter.analysisVersion,
        pageStart: chapter.pageStart,
        pageEnd: chapter.pageEnd,
      },
      topics: [...topics]
        .sort((a, b) => (a.priorityRank ?? 9999) - (b.priorityRank ?? 9999) || a.position - b.position)
        .map((t) => {
          const tier = levelToPracticeTier(t.complexityLevel);
          return {
            id: String(t._id),
            key: t.key,
            parentTopicId: t.parentTopicId ? String(t.parentTopicId) : null,
            titleBn: t.titleBn,
            summaryBn: t.summaryBn,
            printedStart: t.printedStart,
            printedEnd: t.printedEnd,
            pageStart: t.pageStart,
            pageEnd: t.pageEnd,
            practiceTier: tier.practiceTier,
            tierLabelBn: tier.labelBn,
            important: t.isEssential,
            priorityRank: t.priorityRank,
            questionBudget: t.questionBudget,
            levelTargets: t.levelTargets,
          };
        }),
      dependencies: dependencies.map((d) => ({
        topicId: String(d.topicId),
        requiresTopicId: String(d.requiresTopicId),
        kind: d.kind,
        rationale: d.rationale,
        evidencePages: d.evidencePages,
      })),
      knowledgeItemsCount: knowledgeItems.length,
      chunksCount: chunks.length,
    };
  }

  async deleteDocument(docId: string, userId: string): Promise<void> {
    const deleted = await withTransaction(async (session) => {
      return documentRepository.softDeleteAndCascade(docId, userId, session);
    });
    if (!deleted) {
      throw Errors.notFound("DOCUMENT_NOT_FOUND", "ডকুমেন্টটি খুঁজে পাওয়া যায়নি।");
    }
    await storageService.deleteDocumentFiles(userId, docId);
  }

  async retryDocument(docId: string, userId: string) {
    const doc = await documentRepository.findByIdForUser(docId, userId);
    if (!doc) {
      throw Errors.notFound("DOCUMENT_NOT_FOUND", "ডকুমেন্টটি খুঁজে পাওয়া যায়নি।");
    }

    const latestJob = await jobRepository.findLatestByDocumentId(docId);
    if (latestJob && !TERMINAL_JOB_STATUSES.includes(latestJob.status)) {
      throw Errors.conflict("JOB_ALREADY_ACTIVE", "এই ডকুমেন্টের কাজটি এখনো চলমান আছে।");
    }

    const runConfig = RunConfigSchema.parse({
      minUsablePageRatio: env.MIN_USABLE_PAGE_RATIO,
      maxRepairAttempts: env.MAX_REPAIR_ATTEMPTS,
      maxCostUsd: env.MAX_COST_USD_PER_DOC,
    });

    const job = await withTransaction(async (session) => {
      await documentRepository.updateStatus(
        docId,
        "QUEUED",
        "পুনরায় প্রক্রিয়াকরণের সারিতে যুক্ত হয়েছে।",
        undefined,
        session
      );
      return jobRepository.create(
        {
          documentId: doc._id as Types.ObjectId,
          userId: new Types.ObjectId(userId),
          status: "QUEUED",
          stage: "queued",
          config: runConfig,
        },
        session
      );
    });

    return {
      documentId: String(doc._id),
      jobId: String(job._id),
      status: job.status,
      statusUrl: `/api/v1/jobs/${String(job._id)}`,
    };
  }

  async purgeExpiredDocuments(
    retentionDays: number = env.SOFT_DELETE_RETENTION_DAYS
  ): Promise<{ purged: number; cutoff: Date }> {
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const expired = await documentRepository.findExpiredSoftDeleted(cutoff);

    let purged = 0;
    for (const doc of expired) {
      await storageService.deleteDocumentFiles(String(doc.userId), String(doc._id));
      await documentRepository.hardDeleteDocumentRecord(String(doc._id));
      purged++;
    }

    return { purged, cutoff };
  }
}

export const documentService = new DocumentService();
