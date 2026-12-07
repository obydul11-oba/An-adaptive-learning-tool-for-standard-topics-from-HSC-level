import { ClientSession, Types } from "mongoose";
import { ChapterModel, IChapter } from "../models/chapter.model.js";

export interface UpsertChapterInput {
  documentId: Types.ObjectId;
  subjectId: Types.ObjectId;
  titleBn: string;
  titleEn?: string | null;
  overviewBn: string;
  analysisVersion: number;
  pageStart: number;
  pageEnd: number;
}

export class ChapterRepository {
  async upsertChapter(
    input: UpsertChapterInput,
    session?: ClientSession
  ): Promise<IChapter> {
    return ChapterModel.findOneAndUpdate(
      { documentId: input.documentId, analysisVersion: input.analysisVersion },
      { $set: input },
      { upsert: true, new: true, setDefaultsOnInsert: true, ...(session ? { session } : {}) }
    ).exec();
  }

  async findById(chapterId: string | Types.ObjectId): Promise<IChapter | null> {
    return ChapterModel.findById(chapterId).exec();
  }

  async findLatestByDocumentId(documentId: string | Types.ObjectId): Promise<IChapter | null> {
    return ChapterModel.findOne({ documentId }).sort({ analysisVersion: -1 }).exec();
  }
}

export const chapterRepository = new ChapterRepository();
