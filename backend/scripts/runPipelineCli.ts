import fs from "node:fs/promises";
import path from "node:path";
import { Types } from "mongoose";
import { connectDb, disconnectDb } from "../src/config/db.js";
import { logger } from "../src/core/logger.js";
import { documentRepository } from "../src/repositories/document.repository.js";
import { jobRepository } from "../src/repositories/job.repository.js";
import { userRepository } from "../src/repositories/user.repository.js";
import { RunConfigSchema } from "../src/schemas/enums.js";
import { pdfValidationService } from "../src/services/pdfValidation.service.js";
import { storageService } from "../src/services/storage.service.js";
import { subjectService } from "../src/services/subject.service.js";
import { processSingleJob } from "../src/worker.js";
import { seedDefaultSubjects } from "./seedSubjects.js";

/**
 * Walking-skeleton CLI pipeline runner (PDF §28.1 #1 & Appendix A.15):
 * Usage: npx tsx scripts/runPipelineCli.ts <path-to-pdf> --subject physics [--max-cost 2]
 */
async function main() {
  const args = process.argv.slice(2);
  const pdfArg = args.find((a) => !a.startsWith("--"));
  const subjIdx = args.indexOf("--subject");
  const subjectCode = subjIdx >= 0 ? (args[subjIdx + 1] ?? "physics") : "physics";
  const costIdx = args.indexOf("--max-cost");
  const maxCostUsd = costIdx >= 0 ? Number(args[costIdx + 1] ?? "2") : 2;

  if (!pdfArg) {
    console.error("Usage: npx tsx scripts/runPipelineCli.ts <pdfPath> --subject physics [--max-cost 2]");
    process.exit(1);
  }

  await storageService.ensureBaseDirs();
  await connectDb();
  await seedDefaultSubjects();

  const subject = await subjectService.requireActiveSubject(subjectCode);
  let cliUser = await userRepository.findByEmail("cli-runner@local.dev");
  if (!cliUser) {
    cliUser = await userRepository.create({
      email: "cli-runner@local.dev",
      passwordHash: "cli-disabled",
      displayName: "CLI Runner",
      role: "ADMIN",
      dailyUploadQuota: 999,
    });
  }

  const buffer = await fs.readFile(path.resolve(pdfArg));
  const pageCount = await pdfValidationService.validate(buffer);
  const docId = new Types.ObjectId();
  const storagePath = await storageService.saveUpload(String(cliUser._id), String(docId), buffer);

  await documentRepository.create({
    _id: docId,
    userId: cliUser._id as Types.ObjectId,
    subjectId: subject._id as Types.ObjectId,
    subjectCode: subject.code,
    title: path.basename(pdfArg),
    originalFilename: path.basename(pdfArg),
    storagePath,
    fileSha256: "cli-" + String(docId),
    fileSizeBytes: buffer.length,
    pageCount,
    status: "QUEUED",
    statusMessageBn: "CLI রানার থেকে সারিবদ্ধ।",
  });

  const job = await jobRepository.create({
    documentId: docId,
    userId: cliUser._id as Types.ObjectId,
    config: RunConfigSchema.parse({ maxCostUsd }),
  });

  await processSingleJob("cli-worker");

  const finalJob = await jobRepository.findById(String(job._id));
  const finalDoc = await documentRepository.findById(String(docId));
  logger.info(
    {
      documentId: String(docId),
      jobId: String(job._id),
      status: finalJob?.status,
      costUsd: finalJob?.costUsd,
      chapterId: finalDoc?.chapterId ? String(finalDoc.chapterId) : null,
    },
    "CLI pipeline completed"
  );

  await disconnectDb();
}

main().catch(async (err) => {
  console.error(err);
  await disconnectDb().catch(() => undefined);
  process.exit(1);
});
