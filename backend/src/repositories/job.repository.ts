import { ClientSession, Types } from "mongoose";
import { IJobProgress, IProcessingJob, ProcessingJobModel } from "../models/processingJob.model.js";
import { ACTIVE_JOB_STATUSES, JobStatus, RunConfig } from "../schemas/enums.js";

export interface CreateJobRecord {
  documentId: Types.ObjectId;
  userId: Types.ObjectId;
  status?: JobStatus;
  stage?: string;
  config: RunConfig;
  priority?: number;
}

export class JobRepository {
  async create(data: CreateJobRecord, session?: ClientSession): Promise<IProcessingJob> {
    const [job] = await ProcessingJobModel.create(
      [
        {
          documentId: data.documentId,
          userId: data.userId,
          status: data.status ?? "QUEUED",
          stage: data.stage ?? "queued",
          config: data.config,
          priority: data.priority ?? 100,
        },
      ],
      session ? { session } : undefined
    );
    if (!job) throw new Error("Failed to create processing job");
    return job;
  }

  async findByIdForUser(
    jobId: string | Types.ObjectId,
    userId: string | Types.ObjectId
  ): Promise<IProcessingJob | null> {
    return ProcessingJobModel.findOne({ _id: jobId, userId }).exec();
  }

  async findLatestByDocumentId(documentId: string | Types.ObjectId): Promise<IProcessingJob | null> {
    return ProcessingJobModel.findOne({ documentId }).sort({ createdAt: -1 }).exec();
  }

  async countPendingOrActiveByUser(userId: string | Types.ObjectId): Promise<number> {
    return ProcessingJobModel.countDocuments({
      userId,
      status: { $in: ["QUEUED", ...ACTIVE_JOB_STATUSES] },
    }).exec();
  }

  /**
   * Atomically claims the highest-priority queued job or a stale active job whose heartbeat expired.
   * Respects fair per-user active job cap so one user cannot starve others.
   */
  async claimNextJob(
    workerId: string,
    staleTimeoutMs: number,
    maxActivePerUser: number
  ): Promise<IProcessingJob | null> {
    const staleCutoff = new Date(Date.now() - staleTimeoutMs);

    // Find users currently at or above the active-job concurrency cap (excluding stale jobs)
    const saturatedUsers = await ProcessingJobModel.aggregate<{ _id: Types.ObjectId; count: number }>([
      {
        $match: {
          status: { $in: ACTIVE_JOB_STATUSES },
          heartbeatAt: { $gte: staleCutoff },
        },
      },
      { $group: { _id: "$userId", count: { $sum: 1 } } },
      { $match: { count: { $gte: maxActivePerUser } } },
    ]).exec();

    const excludedUserIds = saturatedUsers.map((u) => u._id);
    const now = new Date();

    const queuedClause: Record<string, unknown> = { status: "QUEUED" };
    if (excludedUserIds.length > 0) {
      queuedClause.userId = { $nin: excludedUserIds };
    }

    return ProcessingJobModel.findOneAndUpdate(
      {
        $or: [
          queuedClause,
          {
            status: { $in: ACTIVE_JOB_STATUSES },
            heartbeatAt: { $lt: staleCutoff },
          },
        ],
      },
      [
        {
          $set: {
            status: {
              $cond: [{ $eq: ["$status", "QUEUED"] }, "PROCESSING", "$status"],
            },
            lockedBy: workerId,
            heartbeatAt: now,
            startedAt: { $ifNull: ["$startedAt", now] },
            attempts: { $add: ["$attempts", 1] },
          },
        },
      ],
      {
        sort: { priority: -1, createdAt: 1 },
        new: true,
      }
    ).exec();
  }

  async updateHeartbeat(jobId: string | Types.ObjectId, workerId: string): Promise<boolean> {
    const res = await ProcessingJobModel.updateOne(
      { _id: jobId, lockedBy: workerId, status: { $in: ACTIVE_JOB_STATUSES } },
      { $set: { heartbeatAt: new Date() } }
    ).exec();
    return res.modifiedCount > 0;
  }

  async updateProgress(
    jobId: string | Types.ObjectId,
    updates: {
      status?: JobStatus;
      stage?: string;
      progress?: IJobProgress;
      checkpointState?: Record<string, unknown> | null;
      costUsd?: number;
    },
    session?: ClientSession
  ): Promise<void> {
    await ProcessingJobModel.updateOne(
      { _id: jobId },
      { $set: updates },
      session ? { session } : undefined
    ).exec();
  }

  async incrementCost(jobId: string | Types.ObjectId, deltaUsd: number): Promise<number> {
    const updated = await ProcessingJobModel.findByIdAndUpdate(
      jobId,
      { $inc: { costUsd: deltaUsd } },
      { new: true }
    ).exec();
    return updated?.costUsd ?? 0;
  }

  async findById(jobId: string | Types.ObjectId): Promise<IProcessingJob | null> {
    return ProcessingJobModel.findById(jobId).exec();
  }

  async markTerminal(
    jobId: string | Types.ObjectId,
    status: "COMPLETED" | "PARTIALLY_COMPLETED" | "FAILED" | "NEEDS_REVIEW",
    stage: string,
    progress: IJobProgress,
    error: Record<string, unknown> | null = null,
    session?: ClientSession
  ): Promise<void> {
    await ProcessingJobModel.updateOne(
      { _id: jobId },
      {
        $set: {
          status,
          stage,
          progress,
          error,
          lockedBy: null,
          finishedAt: new Date(),
        },
      },
      session ? { session } : undefined
    ).exec();
  }
}

export const jobRepository = new JobRepository();
