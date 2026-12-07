import { Types } from "mongoose";
import { withTransaction } from "../config/db.js";
import { Errors } from "../core/errors.js";
import { documentRepository } from "../repositories/document.repository.js";
import { progressRepository } from "../repositories/progress.repository.js";
import { questionRepository } from "../repositories/question.repository.js";
import { RecordAttemptBody } from "../schemas/learning.schema.js";
import { getSubjectModule } from "../subjects/registry.js";
import { bnDigitsToAscii } from "./textNormalizer.service.js";
import { toStudentQuestionDto } from "./topic.service.js";

export class QuestionService {
  private async requireOwnedVerifiedQuestion(questionId: string, userId: string) {
    const question = await questionRepository.findById(questionId);
    if (!question || question.status !== "VERIFIED") {
      throw Errors.notFound("QUESTION_NOT_FOUND", "প্রশ্নটি খুঁজে পাওয়া যায়নি।");
    }
    const doc = await documentRepository.findByIdForUser(question.documentId, userId);
    if (!doc) {
      throw Errors.notFound("QUESTION_NOT_FOUND", "প্রশ্নটি খুঁজে পাওয়া যায়নি।");
    }
    return { question, doc };
  }

  async getQuestion(questionId: string, userId: string) {
    const { question, doc } = await this.requireOwnedVerifiedQuestion(questionId, userId);
    const subjectMod = getSubjectModule(doc.subjectCode);
    const qTypeLabels = new Map(subjectMod.questionTypes().map((q) => [q.code, q.labelBn]));
    return toStudentQuestionDto(question, qTypeLabels);
  }

  async getSolution(questionId: string, userId: string) {
    const { question } = await this.requireOwnedVerifiedQuestion(questionId, userId);
    const solution = await questionRepository.findCurrentSolution(questionId);
    if (!solution) {
      throw Errors.notFound("SOLUTION_NOT_FOUND", "সমাধানটি এখনো প্রস্তুত হয়নি।");
    }

    return {
      questionId: String(question._id),
      correctOption: question.qtype === "MCQ" ? question.correctOption : undefined,
      shortAnswerBn: solution.shortAnswerBn,
      steps: solution.steps,
      cqPartSolutions: solution.cqPartSolutions,
      finalAnswer: solution.finalAnswer,
      explanationBn: solution.explanationBn,
      formulasUsed: solution.formulasUsed,
      textbookReference: {
        pages: solution.textbookReference?.printedPages ?? question.source?.printedPages ?? [],
        supportingQuote: solution.textbookReference?.supportingQuote ?? null,
      },
      verification: {
        status: "VERIFIED",
        badgeBn: "স্বয়ংক্রিয়ভাবে যাচাইকৃত",
      },
    };
  }

  async recordAttempt(questionId: string, userId: string, input: RecordAttemptBody) {
    const { question } = await this.requireOwnedVerifiedQuestion(questionId, userId);

    let isCorrect: boolean | null = null;

    if (question.qtype === "MCQ") {
      if (
        input.selectedOption === null ||
        input.selectedOption === undefined ||
        input.selectedOption < 0 ||
        input.selectedOption > 3
      ) {
        throw Errors.unprocessable(
          "INVALID_OPTION",
          "বহুনির্বাচনি প্রশ্নের জন্য ০ থেকে ৩-এর মধ্যে একটি অপশন নির্বাচন করুন।"
        );
      }
      isCorrect = input.selectedOption === question.correctOption;
    } else if (question.computation && input.answerText && input.answerText.trim().length > 0) {
      const numMatch = bnDigitsToAscii(input.answerText).match(/[-+]?\d+(?:\.\d+)?/);
      if (numMatch) {
        const submitted = Number(numMatch[0]);
        const expected = question.computation.expectedValue;
        const tol = Math.max(1e-6, Math.abs(expected) * 0.02);
        isCorrect = Number.isFinite(submitted) && Math.abs(submitted - expected) <= tol;
      }
    }

    const userObjId = new Types.ObjectId(userId);
    const topicObjId = question.topicId as Types.ObjectId;

    const attempt = await withTransaction(async (session) => {
      const created = await progressRepository.createAttempt(
        {
          userId: userObjId,
          documentId: question.documentId as Types.ObjectId,
          chapterId: question.chapterId as Types.ObjectId,
          topicId: topicObjId,
          questionId: question._id as Types.ObjectId,
          selectedOption: input.selectedOption ?? null,
          answerText: input.answerText ?? null,
          isCorrect,
          selfAssessment: input.selfAssessment ?? null,
          viewedSolution: input.viewedSolution ?? false,
          timeSpentS: input.timeSpentS ?? 0,
        },
        session
      );

      await progressRepository.rollupTopicMastery(userObjId, topicObjId, session);
      return created;
    });

    return {
      attemptId: String(attempt._id),
      isCorrect,
      correctOption: question.qtype === "MCQ" ? question.correctOption : null,
      solutionUrl: `/api/v1/questions/${questionId}/solution`,
    };
  }

  async reportQuestion(questionId: string, userId: string, reason: string) {
    const { question } = await this.requireOwnedVerifiedQuestion(questionId, userId);

    await withTransaction(async (session) => {
      await questionRepository.addHumanVerificationAndStatus(
        {
          question,
          solutionId: null,
          newStatus: "NEEDS_REVIEW",
          checkName: "STUDENT_REPORT",
          passed: false,
          reviewerId: new Types.ObjectId(userId),
          details: { reason, reportedAt: new Date().toISOString() },
        },
        session
      );
    });

    return {
      questionId: String(question._id),
      status: "NEEDS_REVIEW",
      messageBn: "আপনার অভিযোগটি পর্যালোচনার জন্য পাঠানো হয়েছে। ধন্যবাদ!",
    };
  }

  async getCheckCountForQuestion(questionId: string): Promise<number> {
    return questionRepository.countChecksByQuestionId(questionId);
  }
}

export const questionService = new QuestionService();
