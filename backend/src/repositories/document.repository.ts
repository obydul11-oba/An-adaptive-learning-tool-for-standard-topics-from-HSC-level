import { ClientSession, Types } from "mongoose";
import { DocumentModel, IDocument, IQualitySummary } from "../models/document.model.js";
import { DocumentPageModel } from "../models/documentPage.model.js";
import { ChapterModel } from "../models/chapter.model.js";
import { TopicModel } from "../models/topic.model.js";
import { TopicDependencyModel } from "../models/topicDependency.model.js";
import { KnowledgeItemModel } from "../models/knowledgeItem.model.js";
import { ContentChunkModel } from "../models/contentChunk.model.js";
import { QuestionModel } from "../models/question.model.js";
import { SolutionModel } from "../models/solution.model.js";
import { StudentAttemptModel } from "../models/studentAttempt.model.js";
import { VerificationResultModel } from "../models/verificationResult.model.js";
import { ProcessingJobModel } from "../models/processingJob.model.js";
import { AgentRunModel } from "../models/agentRun.model.js";
import { JobStatus } from "../schemas/enums.js";

export interface CreateDocumentRecord {
  _id?: Types.ObjectId;
  userId: Types.ObjectId;
  subjectId: Types.ObjectId;
  subjectCode: string;
  title: string | null;
  originalFilename: string;
  storagePath: string;
  fileSha256: string;
  fileSizeBytes: number;
  pageCount: number;
  status: JobStatus;
  statusMessageBn: string;
}

export class DocumentRepository {
  async create(data: CreateDocumentRecord, session?: ClientSession): Promise<IDocument> {
    const [doc] = await DocumentModel.create([data], session ? { session } : undefined);
    if (!doc) throw new Error("Failed to create document record");
    return doc;
  }

  async findByIdForUser(
    docId: string | Types.ObjectId,
    userId: string | Types.ObjectId
  ): Promise<IDocument | null> {
    return DocumentModel.findOne({
      _id: docId,
      userId,
      deletedAt: null,
    }).exec();
  }

  async findById(docId: string | Types.ObjectId): Promise<IDocument | null> {
    return DocumentModel.findOne({ _id: docId, deletedAt: null }).exec();
  }

  async findExistingBySha256(
    userId: string | Types.ObjectId,
    fileSha256: string
  ): Promise<IDocument | null> {
    return DocumentModel.findOne({
      userId,
      fileSha256,
      deletedAt: null,
    })
      .sort({ createdAt: -1 })
      .exec();
  }

  async listByUser(
    userId: string | Types.ObjectId,
    limit: number,
    cursor?: string
  ): Promise<{ items: IDocument[]; nextCursor: string | null }> {
    const filter: Record<string, unknown> = { userId, deletedAt: null };
    if (cursor) {
      filter._id = { $lt: new Types.ObjectId(cursor) };
    }
    const docs = await DocumentModel.find(filter)
      .sort({ _id: -1 })
      .limit(limit + 1)
      .exec();

    const hasMore = docs.length > limit;
    const items = hasMore ? docs.slice(0, limit) : docs;
    const lastItem = items[items.length - 1];
    const nextCursor = hasMore && lastItem ? String(lastItem._id) : null;
    return { items, nextCursor };
  }

  async countUploadedSince(userId: string | Types.ObjectId, since: Date): Promise<number> {
    return DocumentModel.countDocuments({
      userId,
      createdAt: { $gte: since },
      deletedAt: null,
    }).exec();
  }

  async updateStatus(
    docId: string | Types.ObjectId,
    status: JobStatus,
    statusMessageBn: string,
    extra?: { qualitySummary?: IQualitySummary | null; chapterId?: Types.ObjectId | null },
    session?: ClientSession
  ): Promise<void> {
    const update: Record<string, unknown> = { status, statusMessageBn };
    if (extra?.qualitySummary !== undefined) update.qualitySummary = extra.qualitySummary;
    if (extra?.chapterId !== undefined) update.chapterId = extra.chapterId;

    await DocumentModel.updateOne(
      { _id: docId },
      { $set: update },
      session ? { session } : undefined
    ).exec();
  }

  async softDeleteAndCascade(
    docId: string | Types.ObjectId,
    userId: string | Types.ObjectId,
    session?: ClientSession
  ): Promise<IDocument | null> {
    const doc = await DocumentModel.findOneAndUpdate(
      { _id: docId, userId, deletedAt: null },
      { $set: { deletedAt: new Date() } },
      { new: true, ...(session ? { session } : {}) }
    ).exec();

    if (!doc) return null;

    const chapters = await ChapterModel.find(
      { documentId: doc._id },
      { _id: 1 },
      session ? { session } : undefined
    ).exec();
    const chapterIds = chapters.map((c) => c._id);

    if (chapterIds.length > 0) {
      await TopicDependencyModel.deleteMany(
        { chapterId: { $in: chapterIds } },
        session ? { session } : undefined
      ).exec();
      await KnowledgeItemModel.deleteMany(
        { chapterId: { $in: chapterIds } },
        session ? { session } : undefined
      ).exec();
      await TopicModel.deleteMany(
        { chapterId: { $in: chapterIds } },
        session ? { session } : undefined
      ).exec();
      await ChapterModel.deleteMany(
        { _id: { $in: chapterIds } },
        session ? { session } : undefined
      ).exec();
    }

    await StudentAttemptModel.deleteMany(
      { documentId: doc._id },
      session ? { session } : undefined
    ).exec();
    await VerificationResultModel.deleteMany(
      { documentId: doc._id },
      session ? { session } : undefined
    ).exec();
    await SolutionModel.deleteMany(
      { documentId: doc._id },
      session ? { session } : undefined
    ).exec();
    await QuestionModel.deleteMany(
      { documentId: doc._id },
      session ? { session } : undefined
    ).exec();
    await ContentChunkModel.deleteMany(
      { documentId: doc._id },
      session ? { session } : undefined
    ).exec();
    await DocumentPageModel.deleteMany(
      { documentId: doc._id },
      session ? { session } : undefined
    ).exec();
    await ProcessingJobModel.deleteMany(
      { documentId: doc._id },
      session ? { session } : undefined
    ).exec();
    await AgentRunModel.deleteMany(
      { documentId: doc._id },
      session ? { session } : undefined
    ).exec();

    return doc;
  }

  async findExpiredSoftDeleted(cutoff: Date): Promise<IDocument[]> {
    return DocumentModel.find({
      deletedAt: { $ne: null, $lt: cutoff },
    }).exec();
  }

  async hardDeleteDocumentRecord(docId: string | Types.ObjectId): Promise<void> {
    await DocumentModel.deleteOne({ _id: docId }).exec();
  }
}

export const documentRepository = new DocumentRepository();
