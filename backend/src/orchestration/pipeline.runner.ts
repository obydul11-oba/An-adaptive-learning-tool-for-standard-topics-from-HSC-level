import { Types } from "mongoose";
import { plannerService } from "../agents/planner.service.js";
import { prioritizationAgent } from "../agents/prioritization.agent.js";
import { understandingAgent } from "../agents/understanding.agent.js";
import { withTransaction } from "../config/db.js";
import { env } from "../config/env.js";
import { IProcessingJob } from "../models/processingJob.model.js";
import { IQualitySummary } from "../models/document.model.js";
import { documentRepository } from "../repositories/document.repository.js";
import { jobRepository } from "../repositories/job.repository.js";
import { knowledgeRepository } from "../repositories/knowledge.repository.js";
import { pageRepository } from "../repositories/page.repository.js";
import { questionRepository } from "../repositories/question.repository.js";
import { topicRepository } from "../repositories/topic.repository.js";
import { JobStatus, RunConfigSchema } from "../schemas/enums.js";
import { TopicPlan } from "../schemas/prioritization.schema.js";
import { chunkingService } from "../services/chunking.service.js";
import { documentProcessingService } from "../services/documentProcessing.service.js";
import { modelRouter } from "../services/llm/router.service.js";
import { BudgetExceededError } from "../services/usage.service.js";
import { TopicOutcome, topicRunner } from "./topic.runner.js";

export interface PipelineCheckpoint {
  extractionDone?: boolean;
  qualitySummary?: IQualitySummary;
  gateStatus?: "USABLE" | "PARTIAL" | "NEEDS_REVIEW";
  gateMessageBn?: string;
  understandingDone?: boolean;
  chapterId?: string;
  prioritizationDone?: boolean;
  plans?: TopicPlan[];
  completedTopicIds?: string[];
  topicOutcomes?: TopicOutcome[];
}

export class PipelineRunner {
  async runJob(job: IProcessingJob): Promise<void> {
    const jobId = String(job._id);
    const docId = String(job.documentId);
    const doc = await documentRepository.findById(docId);

    if (!doc) {
      await jobRepository.markTerminal(
        jobId,
        "FAILED",
        "validate_upload",
        { percent: 100, topicsTotal: 0, topicsReady: 0, messageBn: "ডকুমেন্টটি খুঁজে পাওয়া যায়নি।" },
        { code: "DOCUMENT_MISSING" }
      );
      return;
    }

    const runCfg = RunConfigSchema.parse(job.config ?? {});
    const cp: PipelineCheckpoint = {
      completedTopicIds: [],
      topicOutcomes: [],
      ...((job.checkpointState as PipelineCheckpoint | null) ?? {}),
    };

    const saveCheckpoint = async (
      status: JobStatus,
      stage: string,
      percent: number,
      messageBn: string,
      topicsTotal = cp.plans?.length ?? 0,
      topicsReady = cp.completedTopicIds?.length ?? 0
    ) => {
      await jobRepository.updateProgress(jobId, {
        status,
        stage,
        progress: { percent, topicsTotal, topicsReady, messageBn },
        checkpointState: cp as Record<string, unknown>,
      });
    };

    // --- Stage 1: PDF Extraction & Quality Gate ---
    if (!cp.extractionDone) {
      await saveCheckpoint("PROCESSING", "extract_pages", 15, "PDF পৃষ্ঠাগুলো বিশ্লেষণ ও টেক্সট নিষ্কাশন চলছে...");
      await documentRepository.updateStatus(docId, "PROCESSING", "পৃষ্ঠা বিশ্লেষণ চলছে...");

      const outcome = await documentProcessingService.processDocument({
        documentId: docId,
        storagePath: doc.storagePath,
        minUsablePageRatio: runCfg.minUsablePageRatio,
      });

      cp.extractionDone = true;
      cp.qualitySummary = outcome.qualitySummary;
      cp.gateStatus = outcome.gateStatus;
      cp.gateMessageBn = outcome.messageBn;

      if (outcome.gateStatus === "NEEDS_REVIEW") {
        await withTransaction(async (session) => {
          await jobRepository.markTerminal(
            jobId,
            "NEEDS_REVIEW",
            "extract_pages",
            { percent: 100, topicsTotal: 0, topicsReady: 0, messageBn: outcome.messageBn },
            { code: "LOW_USABLE_PAGES", usableRatio: outcome.usableRatio },
            session
          );
          await documentRepository.updateStatus(
            docId,
            "NEEDS_REVIEW",
            outcome.messageBn,
            { qualitySummary: outcome.qualitySummary },
            session
          );
        });
        return;
      }

      await saveCheckpoint("PROCESSING", "extract_pages", 30, "পৃষ্ঠা নিষ্কাশন সম্পন্ন হয়েছে।");
    }

    // If no LLM provider is configured, finish cleanly after extraction
    if (!modelRouter.hasConfiguredProvider()) {
      const status = cp.gateStatus === "PARTIAL" ? "PARTIALLY_COMPLETED" : "COMPLETED";
      const msg = cp.gateMessageBn ?? "পৃষ্ঠা নিষ্কাশন সম্পন্ন হয়েছে।";
      await withTransaction(async (session) => {
        await jobRepository.markTerminal(
          jobId,
          status,
          "extract_pages",
          { percent: 100, topicsTotal: 0, topicsReady: 0, messageBn: msg },
          null,
          session
        );
        await documentRepository.updateStatus(
          docId,
          status,
          msg,
          { qualitySummary: cp.qualitySummary ?? null },
          session
        );
      });
      return;
    }

    const usablePages = await pageRepository.findUsableByDocumentId(docId);

    try {
      // --- Stage 2: Chapter Understanding & Section Chunking ---
      if (!cp.understandingDone || !cp.chapterId) {
        await saveCheckpoint("ANALYZING", "understand_chapter", 35, "অধ্যায়ের টপিক ও ধারণা বিশ্লেষণ চলছে...");
        await documentRepository.updateStatus(
          docId,
          "ANALYZING",
          "অধ্যায় বিশ্লেষণ চলছে...",
          { qualitySummary: cp.qualitySummary ?? null }
        );

        const understandRes = await understandingAgent.analyzeAndPersist({
          jobId,
          documentId: docId,
          subjectId: String(doc.subjectId),
          subjectCode: doc.subjectCode,
          usablePages,
          config: runCfg,
        });

        if (understandRes.status === "NEEDS_REVIEW" || !understandRes.chapterId) {
          const msg = "অধ্যায়ের গঠন স্পষ্টভাবে চিহ্নিত করা যায়নি; পর্যালোচনা প্রয়োজন।";
          await withTransaction(async (session) => {
            await jobRepository.markTerminal(
              jobId,
              "NEEDS_REVIEW",
              "understand_chapter",
              { percent: 100, topicsTotal: 0, topicsReady: 0, messageBn: msg },
              { code: "UNDERSTANDING_INVALID", problems: understandRes.problems ?? [] },
              session
            );
            await documentRepository.updateStatus(
              docId,
              "NEEDS_REVIEW",
              msg,
              { qualitySummary: cp.qualitySummary ?? null },
              session
            );
          });
          return;
        }

        await chunkingService.chunkAndPersistChapter({
          documentId: docId,
          chapterId: understandRes.chapterId,
          usablePages,
        });

        cp.understandingDone = true;
        cp.chapterId = understandRes.chapterId;
        await saveCheckpoint("ANALYZING", "understand_chapter", 40, "অধ্যায়ের কাঠামো তৈরি হয়েছে।");
      }

      const chapterId = cp.chapterId!;

      // --- Stage 3: Prioritization & Deterministic Planning ---
      if (!cp.prioritizationDone || !cp.plans) {
        await saveCheckpoint("ANALYZING", "analyze_topics", 42, "টপিকের গুরুত্ব ও অনুশীলন পরিকল্পনা তৈরি হচ্ছে...");
        const analyzedTopics = await prioritizationAgent.analyzeAndPersist({
          jobId,
          documentId: docId,
          chapterId,
          subjectCode: doc.subjectCode,
          usablePages,
          config: runCfg,
        });

        const planRes = await plannerService.planAndPersist({
          chapterId,
          analyzedTopics,
          config: runCfg,
        });

        cp.prioritizationDone = true;
        cp.plans = planRes.plans;
        await saveCheckpoint(
          "GENERATING_QUESTIONS",
          "plan_selection",
          45,
          "প্রশ্ন তৈরি শুরু হচ্ছে...",
          cp.plans.length,
          0
        );
      }

      // --- Stage 4: Parallel Topic Fan-Out (Resumable) ---
      const plans = cp.plans!;
      const completedSet = new Set(cp.completedTopicIds ?? []);
      const pendingPlans = plans.filter((p) => !completedSet.has(p.topicId));

      if (pendingPlans.length > 0) {
        await documentRepository.updateStatus(
          docId,
          "GENERATING_QUESTIONS",
          `টপিক-ভিত্তিক প্রশ্ন ও সমাধান তৈরি হচ্ছে (${completedSet.size}/${plans.length})...`,
          {
            qualitySummary: cp.qualitySummary ?? null,
            chapterId: new Types.ObjectId(chapterId),
          }
        );

        const [allTopics, allDeps, chapterKnowledge, existingQs] = await Promise.all([
          topicRepository.findByChapterId(chapterId),
          topicRepository.findDependenciesByChapterId(chapterId),
          knowledgeRepository.findByChapterId(chapterId),
          questionRepository.findExistingForChapter(chapterId),
        ]);

        const topicById = new Map(allTopics.map((t) => [String(t._id), t]));
        const prereqsByTopic = new Map<string, string[]>();
        for (const d of allDeps) {
          if (d.kind !== "PREREQUISITE") continue;
          const tId = String(d.topicId);
          const list = prereqsByTopic.get(tId) ?? [];
          list.push(String(d.requiresTopicId));
          prereqsByTopic.set(tId, list);
        }

        const existingQuestionsPool = existingQs.map((q) => ({
          questionBn: q.questionBn,
          contentHash: q.contentHash,
        }));

        const maxConc = Math.max(1, env.GRAPH_MAX_CONCURRENCY);
        for (let i = 0; i < pendingPlans.length; i += maxConc) {
          const chunk = pendingPlans.slice(i, i + maxConc);
          const batchOutcomes = await Promise.all(
            chunk.map(async (plan) => {
              const topic = topicById.get(plan.topicId);
              if (!topic) {
                return {
                  topicId: plan.topicId,
                  topicKey: plan.topicKey,
                  status: "FAILED" as const,
                  approvedCount: 0,
                  needsReviewCount: 0,
                  rejectedCount: 0,
                };
              }
              return topicRunner.runTopic({
                jobId,
                documentId: docId,
                chapterId,
                subjectCode: doc.subjectCode,
                topic,
                plan,
                allUsablePages: usablePages,
                chapterKnowledge,
                prerequisiteTopicIds: prereqsByTopic.get(plan.topicId) ?? [],
                existingQuestions: existingQuestionsPool,
                config: runCfg,
              });
            })
          );

          for (const out of batchOutcomes) {
            completedSet.add(out.topicId);
            cp.completedTopicIds = Array.from(completedSet);
            cp.topicOutcomes = [...(cp.topicOutcomes ?? []), out];
          }

          const pct = Math.min(
            95,
            45 + Math.round((completedSet.size / Math.max(1, plans.length)) * 50)
          );
          await saveCheckpoint(
            completedSet.size < plans.length ? "GENERATING_QUESTIONS" : "VERIFYING",
            "topic_pipeline",
            pct,
            `প্রশ্ন ও যাচাইকরণ সম্পন্ন হয়েছে (${completedSet.size}/${plans.length} টপিক)।`,
            plans.length,
            completedSet.size
          );
        }
      }

      // --- Stage 5: Aggregate & Finalize ---
      const outcomes = cp.topicOutcomes ?? [];
      const usableTopicsCount = outcomes.filter((o) => o.approvedCount > 0).length;
      const allComplete =
        plans.length > 0 && outcomes.every((o) => o.status === "COMPLETED") && cp.gateStatus !== "PARTIAL";

      let finalStatus: "COMPLETED" | "PARTIALLY_COMPLETED" | "NEEDS_REVIEW" | "FAILED";
      let finalMsgBn: string;

      if (allComplete) {
        finalStatus = "COMPLETED";
        finalMsgBn = `সবগুলো টপিকের (${plans.length}/${plans.length}) প্রশ্ন ও সমাধান যাচাইকৃত অবস্থায় তৈরি হয়েছে।`;
      } else if (usableTopicsCount > 0) {
        finalStatus = "PARTIALLY_COMPLETED";
        finalMsgBn = `${usableTopicsCount}/${plans.length}টি টপিকের যাচাইকৃত প্রশ্ন প্রস্তুত হয়েছে।`;
      } else if (outcomes.some((o) => o.needsReviewCount > 0)) {
        finalStatus = "NEEDS_REVIEW";
        finalMsgBn = "উৎপাদিত প্রশ্নগুলোর মানবিক পর্যালোচনা প্রয়োজন।";
      } else {
        finalStatus = "FAILED";
        finalMsgBn = "কোনো ব্যবহারযোগ্য প্রশ্ন তৈরি করা যায়নি।";
      }

      await withTransaction(async (session) => {
        await jobRepository.markTerminal(
          jobId,
          finalStatus,
          "finalize",
          {
            percent: 100,
            topicsTotal: plans.length,
            topicsReady: usableTopicsCount,
            messageBn: finalMsgBn,
          },
          null,
          session
        );
        await documentRepository.updateStatus(
          docId,
          finalStatus,
          finalMsgBn,
          {
            qualitySummary: cp.qualitySummary ?? null,
            chapterId: new Types.ObjectId(chapterId),
          },
          session
        );
      });
    } catch (err) {
      if (err instanceof BudgetExceededError) {
        const msg = "নির্ধারিত বাজেট সীমা পূর্ণ হওয়ায় আংশিক ফলাফল সংরক্ষণ করা হয়েছে।";
        await withTransaction(async (session) => {
          await jobRepository.markTerminal(
            jobId,
            "PARTIALLY_COMPLETED",
            "budget_guard",
            {
              percent: 100,
              topicsTotal: cp.plans?.length ?? 0,
              topicsReady: (cp.topicOutcomes ?? []).filter((o) => o.approvedCount > 0).length,
              messageBn: msg,
            },
            { code: "BUDGET_EXCEEDED", costUsd: err.currentCostUsd },
            session
          );
          await documentRepository.updateStatus(
            docId,
            "PARTIALLY_COMPLETED",
            msg,
            {
              qualitySummary: cp.qualitySummary ?? null,
              ...(cp.chapterId ? { chapterId: new Types.ObjectId(cp.chapterId) } : {}),
            },
            session
          );
        });
        return;
      }
      throw err;
    }
  }
}

export const pipelineRunner = new PipelineRunner();
