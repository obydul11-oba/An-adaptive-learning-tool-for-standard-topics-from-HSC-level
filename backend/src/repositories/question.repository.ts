import crypto from "node:crypto";
import { ClientSession, Types } from "mongoose";
import { IQuestion, QuestionModel } from "../models/question.model.js";
import { ICQPartSolution, ISolution, SolutionModel } from "../models/solution.model.js";
import {
  IVerificationResult,
  VerificationResultModel,
} from "../models/verificationResult.model.js";
import { QuestionStatus, QType } from "../schemas/enums.js";
import { GeneratedItem } from "../schemas/question.schema.js";
import { CheckResult, VerificationDecision } from "../schemas/verification.schema.js";
import { textNormalizerService } from "../services/textNormalizer.service.js";

export function computeQuestionContentHash(questionBn: string): string {
  const norm = textNormalizerService.normalizeSearch(questionBn);
  return crypto.createHash("sha256").update(norm).digest("hex");
}

export function decisionToQuestionStatus(decision: VerificationDecision): QuestionStatus {
  switch (decision) {
    case "APPROVED":
      return "VERIFIED";
    case "REJECTED":
      return "REJECTED";
    default:
      return "NEEDS_REVIEW";
  }
}

export class QuestionRepository {
  async findById(questionId: string | Types.ObjectId): Promise<IQuestion | null> {
    return QuestionModel.findById(questionId).exec();
  }

  async findByTopicId(
    topicId: string | Types.ObjectId,
    options: { status?: QuestionStatus } = {}
  ): Promise<IQuestion[]> {
    const filter: Record<string, unknown> = { topicId };
    if (options.status) filter.status = options.status;
    return QuestionModel.find(filter).sort({ level: 1, createdAt: 1 }).exec();
  }

  async findVerifiedByTopicPaginated(
    topicId: string | Types.ObjectId,
    options: { level?: 1 | 2 | 3; qtype?: QType; limit: number; cursor?: string }
  ): Promise<{ items: IQuestion[]; nextCursor: string | null }> {
    const filter: Record<string, unknown> = { topicId, status: "VERIFIED" };
    if (options.level !== undefined) filter.level = options.level;
    if (options.qtype !== undefined) filter.qtype = options.qtype;
    if (options.cursor) {
      filter._id = { $lt: new Types.ObjectId(options.cursor) };
    }
    const docs = await QuestionModel.find(filter)
      .sort({ _id: -1 })
      .limit(options.limit + 1)
      .exec();
    const hasMore = docs.length > options.limit;
    const items = hasMore ? docs.slice(0, options.limit) : docs;
    const last = items[items.length - 1];
    return { items, nextCursor: hasMore && last ? String(last._id) : null };
  }

  async countVerifiedGroupedByTopicAndLevel(
    chapterId: string | Types.ObjectId
  ): Promise<Map<string, { core: number; standard: number; advanced: number }>> {
    const rows = await QuestionModel.aggregate<{
      _id: { topicId: Types.ObjectId; level: 1 | 2 | 3 };
      count: number;
    }>([
      { $match: { chapterId: new Types.ObjectId(String(chapterId)), status: "VERIFIED" } },
      { $group: { _id: { topicId: "$topicId", level: "$level" }, count: { $sum: 1 } } },
    ]).exec();

    const map = new Map<string, { core: number; standard: number; advanced: number }>();
    for (const r of rows) {
      const tid = String(r._id.topicId);
      const entry = map.get(tid) ?? { core: 0, standard: 0, advanced: 0 };
      if (r._id.level === 1) entry.core += r.count;
      else if (r._id.level === 2) entry.standard += r.count;
      else entry.advanced += r.count;
      map.set(tid, entry);
    }
    return map;
  }

  async addHumanVerificationAndStatus(
    params: {
      question: IQuestion;
      solutionId: Types.ObjectId | null;
      newStatus: QuestionStatus;
      checkName: string;
      passed: boolean;
      reviewerId: Types.ObjectId;
      details: Record<string, unknown>;
    },
    session?: ClientSession
  ): Promise<void> {
    await QuestionModel.updateOne(
      { _id: params.question._id },
      { $set: { status: params.newStatus } },
      session ? { session } : undefined
    ).exec();

    await VerificationResultModel.create(
      [
        {
          documentId: params.question.documentId,
          questionId: params.question._id,
          solutionId: params.solutionId,
          stage: "HUMAN",
          checkName: params.checkName,
          verifierType: "HUMAN",
          passed: params.passed,
          severity: "HARD",
          score: params.passed ? 1 : 0,
          details: params.details,
          modelName: null,
          agentRunId: null,
          reviewerId: params.reviewerId,
        },
      ],
      session ? { session } : undefined
    );
  }

  async adminEditAndApproveVersion(
    params: {
      oldQuestion: IQuestion;
      oldSolution: ISolution | null;
      reviewerId: Types.ObjectId;
      note: string;
      edits: {
        questionBn?: string;
        optionsBn?: string[];
        correctOption?: number;
        shortAnswerBn?: string;
        finalAnswer?: string | null;
        explanationBn?: string | null;
        steps?: Array<{ titleBn: string; bodyBn: string; latex?: string | null }>;
      };
    },
    session?: ClientSession
  ): Promise<{ question: IQuestion; solution: ISolution }> {
    const { oldQuestion, oldSolution, edits } = params;
    const newVersion = oldQuestion.version + 1;
    const newQuestionBn = edits.questionBn ?? oldQuestion.questionBn;

    await QuestionModel.updateOne(
      { _id: oldQuestion._id },
      { $set: { status: "SUPERSEDED" } },
      session ? { session } : undefined
    ).exec();

    await SolutionModel.updateMany(
      { questionId: oldQuestion._id, isCurrent: true },
      { $set: { isCurrent: false } },
      session ? { session } : undefined
    ).exec();

    const [newQuestion] = await QuestionModel.create(
      [
        {
          questionGroupId: oldQuestion.questionGroupId,
          version: newVersion,
          supersedesId: oldQuestion._id,
          documentId: oldQuestion.documentId,
          chapterId: oldQuestion.chapterId,
          topicId: oldQuestion.topicId,
          subtopicId: oldQuestion.subtopicId,
          qtype: oldQuestion.qtype,
          level: oldQuestion.level,
          questionBn: newQuestionBn,
          options: edits.optionsBn ?? oldQuestion.options,
          correctOption: edits.correctOption ?? oldQuestion.correctOption,
          cqParts: oldQuestion.cqParts,
          computation: oldQuestion.computation,
          equation: oldQuestion.equation,
          marks: oldQuestion.marks,
          source: oldQuestion.source,
          status: "VERIFIED",
          contentHash: computeQuestionContentHash(newQuestionBn),
          agentRunId: oldQuestion.agentRunId,
        },
      ],
      session ? { session } : undefined
    );
    if (!newQuestion) throw new Error("Failed to create edited question version");

    const [newSolution] = await SolutionModel.create(
      [
        {
          documentId: oldQuestion.documentId,
          questionId: newQuestion._id,
          version: 1,
          isCurrent: true,
          shortAnswerBn: edits.shortAnswerBn ?? oldSolution?.shortAnswerBn ?? "",
          steps: edits.steps ?? oldSolution?.steps ?? [],
          cqPartSolutions: oldSolution?.cqPartSolutions ?? null,
          finalAnswer:
            edits.finalAnswer !== undefined
              ? edits.finalAnswer
              : (oldSolution?.finalAnswer ?? null),
          explanationBn:
            edits.explanationBn !== undefined
              ? edits.explanationBn
              : (oldSolution?.explanationBn ?? null),
          formulasUsed: oldSolution?.formulasUsed ?? [],
          textbookReference: oldSolution?.textbookReference ?? oldQuestion.source,
          agentRunId: oldSolution?.agentRunId ?? null,
        },
      ],
      session ? { session } : undefined
    );
    if (!newSolution) throw new Error("Failed to create edited solution version");

    await VerificationResultModel.create(
      [
        {
          documentId: oldQuestion.documentId,
          questionId: newQuestion._id,
          solutionId: newSolution._id,
          stage: "HUMAN",
          checkName: "HUMAN_EDIT_APPROVE",
          verifierType: "HUMAN",
          passed: true,
          severity: "HARD",
          score: 1,
          details: { note: params.note, supersedesId: String(oldQuestion._id) },
          modelName: null,
          agentRunId: null,
          reviewerId: params.reviewerId,
        },
      ],
      session ? { session } : undefined
    );

    return { question: newQuestion, solution: newSolution };
  }

  async findExistingForChapter(chapterId: string | Types.ObjectId): Promise<IQuestion[]> {
    return QuestionModel.find({
      chapterId,
      status: { $in: ["VERIFIED", "DRAFT", "NEEDS_REVIEW"] },
    }).exec();
  }

  async findCurrentSolution(questionId: string | Types.ObjectId): Promise<ISolution | null> {
    return SolutionModel.findOne({ questionId, isCurrent: true }).exec();
  }

  async findChecksByQuestionId(
    questionId: string | Types.ObjectId
  ): Promise<IVerificationResult[]> {
    return VerificationResultModel.find({ questionId }).sort({ createdAt: 1 }).exec();
  }

  async countChecksByQuestionId(questionId: string | Types.ObjectId): Promise<number> {
    return VerificationResultModel.countDocuments({ questionId }).exec();
  }

  async countVerifiedByDocumentId(documentId: string | Types.ObjectId): Promise<number> {
    return QuestionModel.countDocuments({ documentId, status: "VERIFIED" }).exec();
  }

  async listByStatus(
    status: QuestionStatus,
    limit = 20,
    cursor?: string
  ): Promise<{ items: IQuestion[]; nextCursor: string | null }> {
    const filter: Record<string, unknown> = { status };
    if (cursor) {
      filter._id = { $lt: new Types.ObjectId(cursor) };
    }
    const docs = await QuestionModel.find(filter)
      .sort({ _id: -1 })
      .limit(limit + 1)
      .exec();
    const hasMore = docs.length > limit;
    const items = hasMore ? docs.slice(0, limit) : docs;
    const last = items[items.length - 1];
    return { items, nextCursor: hasMore && last ? String(last._id) : null };
  }

  /**
   * Idempotently persists a question, its current solution, and verification_results
   * inside a caller-managed transaction (Appendix A.13).
   */
  async persistVerifiedItem(
    params: {
      documentId: Types.ObjectId;
      chapterId: Types.ObjectId;
      topicId: Types.ObjectId;
      subtopicId?: Types.ObjectId | null;
      questionGroupId: string;
      version: number;
      supersedesId?: Types.ObjectId | null;
      item: GeneratedItem;
      checks: CheckResult[];
      decision: VerificationDecision;
      agentRunId?: Types.ObjectId | null;
    },
    session?: ClientSession
  ): Promise<{ question: IQuestion; solution: ISolution }> {
    const contentHash = computeQuestionContentHash(params.item.questionBn);
    const finalStatus = decisionToQuestionStatus(params.decision);

    // Idempotency guard: if this (questionGroupId, version) already exists, return it
    const existing = await QuestionModel.findOne(
      { questionGroupId: params.questionGroupId, version: params.version },
      null,
      session ? { session } : undefined
    ).exec();
    if (existing) {
      const existingSol = await SolutionModel.findOne(
        { questionId: existing._id, isCurrent: true },
        null,
        session ? { session } : undefined
      ).exec();
      if (existingSol) {
        return { question: existing, solution: existingSol };
      }
    }

    if (params.supersedesId) {
      await QuestionModel.updateOne(
        { _id: params.supersedesId },
        { $set: { status: "SUPERSEDED" } },
        session ? { session } : undefined
      ).exec();
      await SolutionModel.updateMany(
        { questionId: params.supersedesId, isCurrent: true },
        { $set: { isCurrent: false } },
        session ? { session } : undefined
      ).exec();
    }

    const [question] = await QuestionModel.create(
      [
        {
          questionGroupId: params.questionGroupId,
          version: params.version,
          supersedesId: params.supersedesId ?? null,
          documentId: params.documentId,
          chapterId: params.chapterId,
          topicId: params.topicId,
          subtopicId: params.subtopicId ?? null,
          qtype: params.item.qtype,
          level: params.item.level,
          questionBn: params.item.questionBn,
          options: params.item.optionsBn ?? null,
          correctOption: params.item.correctOption ?? null,
          cqParts: params.item.cqParts ?? null,
          computation: params.item.computation ?? null,
          equation: params.item.equation ?? null,
          marks:
            params.item.marks ??
            (params.item.qtype === "CQ" ? 10 : params.item.qtype === "MCQ" ? 1 : 2),
          source: params.item.source,
          status: finalStatus,
          contentHash,
          agentRunId: params.agentRunId ?? null,
        },
      ],
      session ? { session } : undefined
    );

    if (!question) throw new Error("Failed to insert question");

    let shortAnswerBn = "";
    let steps = params.item.solution?.steps ?? [];
    let finalAnswer = params.item.solution?.finalAnswer ?? null;
    const explanationBn = params.item.solution?.explanationBn ?? null;
    let formulasUsed = params.item.solution?.formulasUsed ?? [];
    let textbookReference = params.item.source;
    let cqPartSolutions: ICQPartSolution[] | null = null;

    if (params.item.qtype === "CQ" && params.item.cqParts) {
      cqPartSolutions = params.item.cqParts.map((part) => ({
        label: part.label,
        shortAnswerBn: part.solution.shortAnswerBn,
        steps: part.solution.steps,
        finalAnswer: part.solution.finalAnswer ?? null,
        explanationBn: part.solution.explanationBn ?? null,
        formulasUsed: part.solution.formulasUsed,
        textbookReference: part.solution.textbookReference,
      }));
      shortAnswerBn = params.item.cqParts
        .map((p) => `${p.label}) ${p.solution.shortAnswerBn}`)
        .join("\n");
      steps = [];
      finalAnswer = null;
      formulasUsed = params.item.cqParts.flatMap((p) => p.solution.formulasUsed);
    } else if (params.item.solution) {
      shortAnswerBn = params.item.solution.shortAnswerBn;
      textbookReference = params.item.solution.textbookReference;
    }

    const [solution] = await SolutionModel.create(
      [
        {
          documentId: params.documentId,
          questionId: question._id,
          version: 1,
          isCurrent: true,
          shortAnswerBn,
          steps,
          cqPartSolutions,
          finalAnswer,
          explanationBn,
          formulasUsed,
          textbookReference,
          agentRunId: params.agentRunId ?? null,
        },
      ],
      session ? { session } : undefined
    );

    if (!solution) throw new Error("Failed to insert solution");

    const checkDocs = [
      ...params.checks.map((c) => ({
        documentId: params.documentId,
        questionId: question._id,
        solutionId: solution._id,
        stage: c.stage,
        checkName: c.checkName,
        verifierType: c.verifierType,
        passed: c.passed,
        severity: c.severity,
        score: c.score ?? null,
        details: c.details,
        modelName: c.model ?? null,
        agentRunId: params.agentRunId ?? null,
        reviewerId: null,
      })),
      {
        documentId: params.documentId,
        questionId: question._id,
        solutionId: solution._id,
        stage: "V9",
        checkName: "OVERALL_DECISION",
        verifierType: "DETERMINISTIC" as const,
        passed: params.decision === "APPROVED",
        severity: "HARD" as const,
        score: params.decision === "APPROVED" ? 1 : 0,
        details: { decision: params.decision },
        modelName: null,
        agentRunId: params.agentRunId ?? null,
        reviewerId: null,
      },
    ];

    await VerificationResultModel.insertMany(checkDocs, session ? { session } : {});

    return { question, solution };
  }
}

export const questionRepository = new QuestionRepository();
