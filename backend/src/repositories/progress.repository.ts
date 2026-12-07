import { ClientSession, Types } from "mongoose";
import {
  IStudentAttempt,
  SelfAssessment,
  StudentAttemptModel,
} from "../models/studentAttempt.model.js";
import { IStudentMastery, StudentMasteryModel } from "../models/studentMastery.model.js";

export interface CreateAttemptInput {
  userId: Types.ObjectId;
  documentId: Types.ObjectId;
  chapterId: Types.ObjectId;
  topicId: Types.ObjectId;
  questionId: Types.ObjectId;
  selectedOption: number | null;
  answerText: string | null;
  isCorrect: boolean | null;
  selfAssessment: SelfAssessment | null;
  viewedSolution: boolean;
  timeSpentS: number;
}

export class ProgressRepository {
  async createAttempt(
    input: CreateAttemptInput,
    session?: ClientSession
  ): Promise<IStudentAttempt> {
    const [attempt] = await StudentAttemptModel.create(
      [input],
      session ? { session } : undefined
    );
    if (!attempt) throw new Error("Failed to record student attempt");
    return attempt;
  }

  async rollupTopicMastery(
    userId: Types.ObjectId,
    topicId: Types.ObjectId,
    session?: ClientSession
  ): Promise<IStudentMastery> {
    const attempts = await StudentAttemptModel.find(
      { userId, topicId },
      { isCorrect: 1, selfAssessment: 1, attemptedAt: 1 },
      session ? { session } : undefined
    ).exec();

    const attemptsCount = attempts.length;
    const correctCount = attempts.filter(
      (a) => a.isCorrect === true || (a.isCorrect === null && a.selfAssessment === "GOT_IT")
    ).length;
    const masteryScore =
      attemptsCount > 0 ? Number((correctCount / attemptsCount).toFixed(4)) : 0;
    const lastAttemptAt =
      attempts.reduce((latest, a) => (a.attemptedAt > latest ? a.attemptedAt : latest), new Date(0));

    return StudentMasteryModel.findOneAndUpdate(
      { userId, topicId },
      {
        $set: {
          attemptsCount,
          correctCount,
          masteryScore,
          lastAttemptAt,
          modelVersion: "mvp_rollup_v1",
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true, ...(session ? { session } : {}) }
    ).exec();
  }

  async findMasteryByUser(userId: string | Types.ObjectId): Promise<IStudentMastery[]> {
    return StudentMasteryModel.find({ userId }).exec();
  }

  async findRecentAttempts(
    userId: string | Types.ObjectId,
    limit = 20
  ): Promise<IStudentAttempt[]> {
    return StudentAttemptModel.find({ userId })
      .sort({ attemptedAt: -1 })
      .limit(limit)
      .exec();
  }
}

export const progressRepository = new ProgressRepository();
