import { ClientSession, Types } from "mongoose";
import { ContentChunkModel, IContentChunk } from "../models/contentChunk.model.js";
import { ChunkType } from "../schemas/enums.js";

export interface CreateContentChunkInput {
  documentId: Types.ObjectId;
  chapterId: Types.ObjectId;
  topicId: Types.ObjectId;
  chunkType: ChunkType;
  seq: number;
  pageStart: number;
  pageEnd: number;
  printedLabels: string[];
  textDisplay: string;
  textSearch: string;
  tokenCount: number;
  containsFormula: boolean;
}

export class ChunkRepository {
  async replaceForChapter(
    chapterId: Types.ObjectId,
    chunks: CreateContentChunkInput[],
    session?: ClientSession
  ): Promise<IContentChunk[]> {
    await ContentChunkModel.deleteMany(
      { chapterId },
      session ? { session } : undefined
    ).exec();
    if (chunks.length === 0) return [];
    return ContentChunkModel.insertMany(chunks, session ? { session } : {});
  }

  async findByTopicId(topicId: string | Types.ObjectId): Promise<IContentChunk[]> {
    return ContentChunkModel.find({ topicId }).sort({ seq: 1 }).exec();
  }

  async findByDocumentScope(
    documentId: string | Types.ObjectId,
    topicId?: string | Types.ObjectId
  ): Promise<IContentChunk[]> {
    const filter: Record<string, unknown> = { documentId };
    if (topicId) filter.topicId = topicId;
    return ContentChunkModel.find(filter).sort({ seq: 1 }).exec();
  }

  /**
   * Executes MongoDB $text search scoped strictly to a single document (and optional topic).
   */
  async textSearchScoped(
    documentId: string | Types.ObjectId,
    query: string,
    options: { topicId?: string | Types.ObjectId; limit?: number } = {}
  ): Promise<Array<IContentChunk & { score?: number }>> {
    const filter: Record<string, unknown> = {
      documentId,
      $text: { $search: query },
    };
    if (options.topicId) {
      filter.topicId = options.topicId;
    }
    return ContentChunkModel.find(filter, { score: { $meta: "textScore" } })
      .sort({ score: { $meta: "textScore" } })
      .limit(options.limit ?? 15)
      .exec();
  }
}

export const chunkRepository = new ChunkRepository();
