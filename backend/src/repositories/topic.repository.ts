import { ClientSession, Types } from "mongoose";
import { ITopic, TopicModel } from "../models/topic.model.js";
import { ITopicDependency, TopicDependencyModel } from "../models/topicDependency.model.js";
import { TopicStage } from "../schemas/enums.js";

export interface UpsertTopicInput {
  chapterId: Types.ObjectId;
  parentTopicId?: Types.ObjectId | null;
  key: string;
  titleBn: string;
  titleEn?: string | null;
  summaryBn: string;
  position: number;
  pageStart: number;
  pageEnd: number;
  printedStart: string;
  printedEnd: string;
  analysisVersion: number;
  pipelineStage?: TopicStage;
}

export interface UpsertDependencyInput {
  chapterId: Types.ObjectId;
  topicId: Types.ObjectId;
  requiresTopicId: Types.ObjectId;
  kind: "PREREQUISITE" | "RELATED";
  rationale: string;
  evidencePages: number[];
}

export class TopicRepository {
  async upsertTopic(input: UpsertTopicInput, session?: ClientSession): Promise<ITopic> {
    return TopicModel.findOneAndUpdate(
      { chapterId: input.chapterId, key: input.key },
      { $set: input },
      { upsert: true, new: true, setDefaultsOnInsert: true, ...(session ? { session } : {}) }
    ).exec();
  }

  async findByChapterId(chapterId: string | Types.ObjectId): Promise<ITopic[]> {
    return TopicModel.find({ chapterId }).sort({ position: 1 }).exec();
  }

  async findById(topicId: string | Types.ObjectId): Promise<ITopic | null> {
    return TopicModel.findById(topicId).exec();
  }

  async findByIds(topicIds: Array<string | Types.ObjectId>): Promise<ITopic[]> {
    if (topicIds.length === 0) return [];
    return TopicModel.find({ _id: { $in: topicIds } }).exec();
  }

  async replaceChapterDependencies(
    chapterId: Types.ObjectId,
    deps: UpsertDependencyInput[],
    session?: ClientSession
  ): Promise<ITopicDependency[]> {
    await TopicDependencyModel.deleteMany(
      { chapterId },
      session ? { session } : undefined
    ).exec();
    if (deps.length === 0) return [];
    const safeDeps = deps.filter((d) => String(d.topicId) !== String(d.requiresTopicId));
    if (safeDeps.length === 0) return [];
    return TopicDependencyModel.insertMany(safeDeps, session ? { session } : {});
  }

  async findDependenciesByChapterId(
    chapterId: string | Types.ObjectId
  ): Promise<ITopicDependency[]> {
    return TopicDependencyModel.find({ chapterId }).exec();
  }

  async updateAnalysisFields(
    topicId: string | Types.ObjectId,
    fields: {
      complexityScore: number;
      complexityLevel: 1 | 2 | 3;
      complexityFeatures: Record<string, number>;
      rubricJustification: string | null;
      importanceScore: number;
      isEssential: boolean;
    },
    session?: ClientSession
  ): Promise<void> {
    await TopicModel.updateOne(
      { _id: topicId },
      { $set: fields },
      session ? { session } : undefined
    ).exec();
  }

  async updatePlanFields(
    topicId: string | Types.ObjectId,
    fields: {
      priorityRank: number;
      questionBudget: number;
      levelTargets: { 1: number; 2: number; 3: number };
    },
    session?: ClientSession
  ): Promise<void> {
    await TopicModel.updateOne(
      { _id: topicId },
      { $set: fields },
      session ? { session } : undefined
    ).exec();
  }

  async updatePipelineStage(
    topicId: string | Types.ObjectId,
    pipelineStage: TopicStage,
    session?: ClientSession
  ): Promise<void> {
    await TopicModel.updateOne(
      { _id: topicId },
      { $set: { pipelineStage } },
      session ? { session } : undefined
    ).exec();
  }
}

export const topicRepository = new TopicRepository();
