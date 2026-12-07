import { Types } from "mongoose";
import { withTransaction } from "../config/db.js";
import { Errors } from "../core/errors.js";
import { agentRunRepository } from "../repositories/agentRun.repository.js";
import { documentRepository } from "../repositories/document.repository.js";
import { questionRepository } from "../repositories/question.repository.js";
import { AdminReviewActionBody, adminReviewQueueQuerySchema } from "../schemas/learning.schema.js";
import { z } from "zod";

type ReviewQueueQuery = z.infer<typeof adminReviewQueueQuerySchema>;

export class AdminService {
  async getReviewQueue(query: ReviewQueueQuery) {
    const { items, nextCursor } = await questionRepository.listByStatus(
      query.status,
      query.limit,
      query.cursor
    );

    const enriched = await Promise.all(
      items.map(async (q) => {
        const [solution, checks] = await Promise.all([
          questionRepository.findCurrentSolution(String(q._id)),
          questionRepository.findChecksByQuestionId(String(q._id)),
        ]);

        return {
          id: String(q._id),
          questionGroupId: q.questionGroupId,
          version: q.version,
          documentId: String(q.documentId),
          chapterId: String(q.chapterId),
          topicId: String(q.topicId),
          qtype: q.qtype,
          internalLevel: q.level, // Admin-only internal level visibility
          status: q.status,
          questionBn: q.questionBn,
          optionsBn: q.options,
          correctOption: q.correctOption,
          cqParts: q.cqParts,
          computation: q.computation,
          equation: q.equation,
          source: q.source,
          solution: solution
            ? {
                id: String(solution._id),
                shortAnswerBn: solution.shortAnswerBn,
                steps: solution.steps,
                cqPartSolutions: solution.cqPartSolutions,
                finalAnswer: solution.finalAnswer,
              }
            : null,
          checks: checks.map((c) => ({
            stage: c.stage,
            checkName: c.checkName,
            verifierType: c.verifierType,
            passed: c.passed,
            severity: c.severity,
            score: c.score,
            details: c.details,
            model: c.modelName,
          })),
          createdAt: q.createdAt.toISOString(),
        };
      })
    );

    return { items: enriched, nextCursor };
  }

  async reviewQuestion(
    questionId: string,
    adminUserId: string,
    input: AdminReviewActionBody
  ) {
    const question = await questionRepository.findById(questionId);
    if (!question) {
      throw Errors.notFound("QUESTION_NOT_FOUND", "প্রশ্নটি খুঁজে পাওয়া যায়নি।");
    }

    const solution = await questionRepository.findCurrentSolution(questionId);
    const reviewerObjId = new Types.ObjectId(adminUserId);

    if (input.action === "APPROVE") {
      await withTransaction(async (session) => {
        await questionRepository.addHumanVerificationAndStatus(
          {
            question,
            solutionId: solution ? (solution._id as Types.ObjectId) : null,
            newStatus: "VERIFIED",
            checkName: "HUMAN_APPROVE",
            passed: true,
            reviewerId: reviewerObjId,
            details: { note: input.note },
          },
          session
        );
      });
      return { questionId, status: "VERIFIED", version: question.version };
    }

    if (input.action === "REJECT") {
      await withTransaction(async (session) => {
        await questionRepository.addHumanVerificationAndStatus(
          {
            question,
            solutionId: solution ? (solution._id as Types.ObjectId) : null,
            newStatus: "REJECTED",
            checkName: "HUMAN_REJECT",
            passed: false,
            reviewerId: reviewerObjId,
            details: { note: input.note },
          },
          session
        );
      });
      return { questionId, status: "REJECTED", version: question.version };
    }

    // EDIT -> creates new version + marks previous SUPERSEDED
    const edits = input.editedQuestion ?? {};
    const { question: newQ } = await withTransaction(async (session) => {
      return questionRepository.adminEditAndApproveVersion(
        {
          oldQuestion: question,
          oldSolution: solution,
          reviewerId: reviewerObjId,
          note: input.note,
          edits,
        },
        session
      );
    });

    return {
      questionId: String(newQ._id),
      supersedesId: questionId,
      status: newQ.status,
      version: newQ.version,
    };
  }

  async getDocumentRuns(documentId: string) {
    const doc = await documentRepository.findById(documentId);
    if (!doc) {
      throw Errors.notFound("DOCUMENT_NOT_FOUND", "ডকুমেন্টটি খুঁজে পাওয়া যায়নি।");
    }

    const [runs, verifiedCount] = await Promise.all([
      agentRunRepository.findByDocumentId(documentId),
      questionRepository.countVerifiedByDocumentId(documentId),
    ]);

    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalCostUsd = 0;

    for (const r of runs) {
      totalInputTokens += r.inputTokens;
      totalOutputTokens += r.outputTokens;
      totalCostUsd += r.costUsd;
    }

    return {
      documentId,
      status: doc.status,
      summary: {
        runsCount: runs.length,
        totalInputTokens,
        totalOutputTokens,
        totalCostUsd: Number(totalCostUsd.toFixed(5)),
        verifiedQuestionsCount: verifiedCount,
        costPerApprovedQuestionUsd:
          verifiedCount > 0 ? Number((totalCostUsd / verifiedCount).toFixed(5)) : null,
      },
      runs: runs.map((r) => ({
        id: String(r._id),
        jobId: String(r.jobId),
        topicId: r.topicId ? String(r.topicId) : null,
        agent: r.agent,
        node: r.node,
        provider: r.provider,
        model: r.modelName,
        promptName: r.promptName,
        promptVersion: r.promptVersion,
        attempt: r.attempt,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        costUsd: r.costUsd,
        latencyMs: r.latencyMs,
        outcome: r.outcome,
        startedAt: r.startedAt.toISOString(),
        finishedAt: r.finishedAt.toISOString(),
      })),
    };
  }
}

export const adminService = new AdminService();
