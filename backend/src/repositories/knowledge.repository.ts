import { ClientSession, Types } from "mongoose";
import {
  IKnowledgeItem,
  IKnowledgeSourcePages,
  KnowledgeItemModel,
} from "../models/knowledgeItem.model.js";
import { KnowledgeType } from "../schemas/enums.js";

export interface CreateKnowledgeItemInput {
  chapterId: Types.ObjectId;
  topicId: Types.ObjectId;
  itemType: KnowledgeType;
  titleBn: string;
  contentBn: string;
  latex?: string | null;
  payload?: Record<string, unknown>;
  confidence?: "HIGH" | "LOW";
  sourcePages: IKnowledgeSourcePages;
}

export class KnowledgeRepository {
  async replaceForChapter(
    chapterId: Types.ObjectId,
    items: CreateKnowledgeItemInput[],
    session?: ClientSession
  ): Promise<IKnowledgeItem[]> {
    await KnowledgeItemModel.deleteMany(
      { chapterId },
      session ? { session } : undefined
    ).exec();
    if (items.length === 0) return [];
    return KnowledgeItemModel.insertMany(items, session ? { session } : {});
  }

  async findByTopicId(topicId: string | Types.ObjectId): Promise<IKnowledgeItem[]> {
    return KnowledgeItemModel.find({ topicId }).exec();
  }

  async findByChapterId(chapterId: string | Types.ObjectId): Promise<IKnowledgeItem[]> {
    return KnowledgeItemModel.find({ chapterId }).exec();
  }
}

export const knowledgeRepository = new KnowledgeRepository();
