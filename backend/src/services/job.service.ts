import { pipelineRunner } from "../orchestration/pipeline.runner.js";
import { withTransaction } from "../config/db.js";
import { env } from "../config/env.js";
import { Errors } from "../core/errors.js";
import { IProcessingJob } from "../models/processingJob.model.js";
import { documentRepository } from "../repositories/document.repository.js";
import { jobRepository } from "../repositories/job.repository.js";

export interface JobStatusDto {
  jobId: string;
  documentId: string;
  status: string;
  stage: string;
  progress: IProcessingJob["progress"];
  canViewPartialResults: boolean;
  startedAt: string | null;
  finishedAt: string | null;
}

export class JobService {
  async getJobStatus(jobId: string, userId: string): Promise<JobStatusDto> {
    const job = await jobRepository.findByIdForUser(jobId, userId);
    if (!job) {
      throw Errors.notFound("JOB_NOT_FOUND", "প্রক্রিয়াকরণের তথ্য পাওয়া যায়নি।");
    }

    const canViewPartialResults =
      job.progress.topicsReady > 0 || job.status === "PARTIALLY_COMPLETED" || job.status === "COMPLETED";

    return {
      jobId: String(job._id),
      documentId: String(job.documentId),
      status: job.status,
      stage: job.stage,
      progress: job.progress,
      canViewPartialResults,
      startedAt: job.startedAt ? job.startedAt.toISOString() : null,
      finishedAt: job.finishedAt ? job.finishedAt.toISOString() : null,
    };
  }

  async claimNextJob(workerId: string): Promise<IProcessingJob | null> {
    return jobRepository.claimNextJob(
      workerId,
      env.WORKER_STALE_TIMEOUT_MS,
      env.ACTIVE_JOBS_PER_USER
    );
  }

  async sendHeartbeat(jobId: string, workerId: string): Promise<boolean> {
    return jobRepository.updateHeartbeat(jobId, workerId);
  }

  async executePhase1Pipeline(job: IProcessingJob): Promise<void> {
    await pipelineRunner.runJob(job);
  }

  async failJob(jobId: string, documentId: string, err: unknown): Promise<void> {
    const message = err instanceof Error ? err.message : String(err);
    await withTransaction(async (session) => {
      await jobRepository.markTerminal(
        jobId,
        "FAILED",
        "failed",
        {
          percent: 0,
          topicsTotal: 0,
          topicsReady: 0,
          messageBn: "প্রক্রিয়াকরণে একটি অপ্রত্যাশিত ত্রুটি হয়েছে।",
        },
        { message },
        session
      );
      await documentRepository.updateStatus(
        documentId,
        "FAILED",
        "প্রক্রিয়াকরণ ব্যর্থ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।",
        undefined,
        session
      );
    });
  }
}

export const jobService = new JobService();
