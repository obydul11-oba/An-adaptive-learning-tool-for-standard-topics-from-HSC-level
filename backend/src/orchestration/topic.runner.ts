import crypto from "node:crypto";
import { Types } from "mongoose";
import { generationAgent, GenerationQuotaSlot } from "../agents/generation.agent.js";
import { verificationAgent } from "../agents/verification.agent.js";
import { withTransaction } from "../config/db.js";
import { logger } from "../core/logger.js";
import { IDocumentPage } from "../models/documentPage.model.js";
import { IKnowledgeItem } from "../models/knowledgeItem.model.js";
import { ITopic } from "../models/topic.model.js";
import { questionRepository } from "../repositories/question.repository.js";
import { topicRepository } from "../repositories/topic.repository.js";
import { RunConfig, TopicStage } from "../schemas/enums.js";
import { TopicPlan } from "../schemas/prioritization.schema.js";
import { GeneratedItem } from "../schemas/question.schema.js";
import { CheckResult, VerificationDecision } from "../schemas/verification.schema.js";
import { BudgetExceededError } from "../services/usage.service.js";
import { TopicVerificationContext } from "../subjects/base.contract.js";
import { getSubjectModule } from "../subjects/registry.js";

export interface TopicOutcome {
  topicId: string;
  topicKey: string;
  status: "COMPLETED" | "PARTIAL" | "NEEDS_REVIEW" | "FAILED";
  approvedCount: number;
  needsReviewCount: number;
  rejectedCount: number;
}

export class TopicRunner {
  async runTopic(params: {
    jobId: string;
    documentId: string;
    chapterId: string;
    subjectCode: string;
    topic: ITopic;
    plan: TopicPlan;
    allUsablePages: IDocumentPage[];
    chapterKnowledge: IKnowledgeItem[];
    prerequisiteTopicIds: string[];
    existingQuestions: Array<{ questionBn: string; contentHash: string }>;
    config: RunConfig;
  }): Promise<TopicOutcome> {
    const topicIdStr = String(params.topic._id);
    const docObjId = new Types.ObjectId(params.documentId);
    const chObjId = new Types.ObjectId(params.chapterId);
    const topObjId = new Types.ObjectId(topicIdStr);

    const topicPages = params.allUsablePages.filter(
      (p) => p.pdfIndex >= params.topic.pageStart && p.pdfIndex <= params.topic.pageEnd
    );
    const pagesForContext = topicPages.length > 0 ? topicPages : params.allUsablePages.slice(0, 2);

    const topicKnowledge = params.chapterKnowledge.filter(
      (k) => String(k.topicId) === topicIdStr
    );
    const prereqSet = new Set(params.prerequisiteTopicIds);
    const prereqKnowledge = params.chapterKnowledge.filter((k) =>
      prereqSet.has(String(k.topicId))
    );

    const lowConfidenceFormulaPages = new Set<number>();
    for (const p of pagesForContext) {
      if (p.assets?.formulaCrops?.some((fc) => fc.confidence === "LOW")) {
        lowConfidenceFormulaPages.add(p.pdfIndex);
      }
    }

    const subjectMod = getSubjectModule(params.subjectCode);
    const ctx: TopicVerificationContext = {
      documentId: params.documentId,
      topicId: topicIdStr,
      topicTitleBn: params.topic.titleBn,
      pageStart: params.topic.pageStart,
      pageEnd: params.topic.pageEnd,
      usablePdfIndices: new Set(params.allUsablePages.map((p) => p.pdfIndex)),
      formulaRiskPages: new Set(
        pagesForContext.filter((p) => p.flags.formulaRisk).map((p) => p.pdfIndex)
      ),
      topicPages: pagesForContext.map((p) => ({
        pdfIndex: p.pdfIndex,
        printedLabel: p.printedLabel,
        textDisplay: p.textDisplay,
        textSearch: p.textSearch,
      })),
      knowledgeItems: topicKnowledge,
      constants: subjectMod.constants(),
    };

    const existingPool = [...params.existingQuestions];

    try {
      await topicRepository.updatePipelineStage(topObjId, "GENERATING");

      // 1. Initial batched generation
      const batch = await generationAgent.generateForTopic({
        jobId: params.jobId,
        documentId: params.documentId,
        topic: params.topic,
        plan: params.plan,
        subjectCode: params.subjectCode,
        topicPages: pagesForContext,
        topicKnowledge,
        prerequisiteKnowledge: prereqKnowledge,
        existingStems: existingPool.map((q) => q.questionBn),
        config: params.config,
      });

      await topicRepository.updatePipelineStage(topObjId, "VERIFYING");

      const finalized: Array<{
        item: GeneratedItem;
        checks: CheckResult[];
        decision: VerificationDecision;
        resolvedPdfIndices: number[];
      }> = [];

      // Track slots that need regeneration across attempts
      let pendingQueue: Array<{ item: GeneratedItem; attempt: number }> = batch.items.map(
        (item) => ({ item, attempt: 0 })
      );

      while (pendingQueue.length > 0) {
        const regenSlots: GenerationQuotaSlot[] = [];
        const nextQueue: Array<{ item: GeneratedItem; attempt: number }> = [];

        for (const entry of pendingQueue) {
          const ver = await verificationAgent.verifyItem(entry.item, {
            jobId: params.jobId,
            documentId: params.documentId,
            subjectCode: params.subjectCode,
            topicTitleBn: params.topic.titleBn,
            allUsablePages: params.allUsablePages,
            topicPages: pagesForContext,
            existingQuestions: existingPool,
            ctx,
            config: params.config,
            attempts: entry.attempt,
            lowConfidenceFormulaPages,
          });

          if (
            ver.decision === "APPROVED" ||
            ver.decision === "NEEDS_REVIEW" ||
            ver.decision === "REJECTED"
          ) {
            finalized.push({
              item: entry.item,
              checks: ver.checks,
              decision: ver.decision,
              resolvedPdfIndices: ver.resolvedPdfIndices,
            });
            existingPool.push({
              questionBn: entry.item.questionBn,
              contentHash: "",
            });
          } else if (ver.decision === "REPAIR") {
            const failedChecks = ver.checks.filter((c) => !c.passed);
            const repaired = await generationAgent.repairSolution({
              jobId: params.jobId,
              documentId: params.documentId,
              topicId: topicIdStr,
              subjectCode: params.subjectCode,
              item: entry.item,
              failedChecks,
              topicPages: pagesForContext,
              config: params.config,
            });
            if (repaired.mustRegenerate || !repaired.repairedItem) {
              regenSlots.push({ level: entry.item.level, qtype: entry.item.qtype, count: 1 });
            } else {
              nextQueue.push({ item: repaired.repairedItem, attempt: entry.attempt + 1 });
            }
          } else if (ver.decision === "REGENERATE") {
            regenSlots.push({ level: entry.item.level, qtype: entry.item.qtype, count: 1 });
          }
        }

        if (regenSlots.length > 0) {
          const maxExistingAttempt = Math.max(...pendingQueue.map((p) => p.attempt), 0);
          const nextAttempt = maxExistingAttempt + 1;
          if (nextAttempt <= params.config.maxRepairAttempts) {
            const regenBatch = await generationAgent.generateForTopic({
              jobId: params.jobId,
              documentId: params.documentId,
              topic: params.topic,
              plan: params.plan,
              subjectCode: params.subjectCode,
              topicPages: pagesForContext,
              topicKnowledge,
              prerequisiteKnowledge: prereqKnowledge,
              existingStems: existingPool.map((q) => q.questionBn),
              config: params.config,
              overrideSlots: regenSlots,
            });
            for (const newItem of regenBatch.items) {
              nextQueue.push({ item: newItem, attempt: nextAttempt });
            }
          }
        }

        pendingQueue = nextQueue;
      }

      // 2. Persist all finalized items idempotently in one transaction
      let approvedCount = 0;
      let needsReviewCount = 0;
      let rejectedCount = 0;

      await withTransaction(async (session) => {
        for (const f of finalized) {
          const itemToSave: GeneratedItem = {
            ...f.item,
            source: {
              ...f.item.source,
              pdfIndices:
                f.resolvedPdfIndices.length > 0
                  ? f.resolvedPdfIndices
                  : f.item.source.pdfIndices,
            },
          };

          await questionRepository.persistVerifiedItem(
            {
              documentId: docObjId,
              chapterId: chObjId,
              topicId: topObjId,
              questionGroupId: crypto.randomUUID(),
              version: 1,
              item: itemToSave,
              checks: f.checks,
              decision: f.decision,
            },
            session
          );

          if (f.decision === "APPROVED") approvedCount++;
          else if (f.decision === "REJECTED") rejectedCount++;
          else needsReviewCount++;
        }

        const stage: TopicStage =
          approvedCount > 0 && needsReviewCount === 0
            ? "READY"
            : approvedCount > 0
              ? "PARTIAL"
              : finalized.length > 0
                ? "NEEDS_REVIEW"
                : "FAILED";

        await topicRepository.updatePipelineStage(topObjId, stage, session);
      });

      const status: TopicOutcome["status"] =
        approvedCount > 0 && needsReviewCount === 0
          ? "COMPLETED"
          : approvedCount > 0
            ? "PARTIAL"
            : finalized.length > 0
              ? "NEEDS_REVIEW"
              : "FAILED";

      return {
        topicId: topicIdStr,
        topicKey: params.topic.key,
        status,
        approvedCount,
        needsReviewCount,
        rejectedCount,
      };
    } catch (err) {
      if (err instanceof BudgetExceededError) {
        throw err; // bubble up so PipelineRunner stops all remaining LLM calls
      }
      logger.error({ err, topicId: topicIdStr, topicKey: params.topic.key }, "Topic pipeline failed");
      await topicRepository.updatePipelineStage(topObjId, "FAILED");
      return {
        topicId: topicIdStr,
        topicKey: params.topic.key,
        status: "FAILED",
        approvedCount: 0,
        needsReviewCount: 0,
        rejectedCount: 0,
      };
    }
  }
}

export const topicRunner = new TopicRunner();
