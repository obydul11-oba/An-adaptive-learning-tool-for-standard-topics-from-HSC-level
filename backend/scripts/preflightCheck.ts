import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { connectDb, disconnectDb, withTransaction } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { subjectRepository } from "../src/repositories/subject.repository.js";
import { storageService } from "../src/services/storage.service.js";

const execFileAsync = promisify(execFile);

interface CheckOutcome {
  name: string;
  status: "PASS" | "WARN" | "FAIL";
  detail: string;
}

async function checkExists(relPath: string): Promise<boolean> {
  try {
    await fs.access(path.resolve(process.cwd(), relPath));
    return true;
  } catch {
    return false;
  }
}

/**
 * Production & live-run readiness check:
 * Usage: npx tsx scripts/preflightCheck.ts [--skip-db]
 */
async function main() {
  const skipDb = process.argv.includes("--skip-db");
  const results: CheckOutcome[] = [];

  // 1. Storage writability
  try {
    await storageService.ensureBaseDirs();
    const ok = await storageService.checkWritable();
    results.push({
      name: "storage",
      status: ok ? "PASS" : "FAIL",
      detail: `STORAGE_DIR=${env.STORAGE_DIR}`,
    });
  } catch (err) {
    results.push({
      name: "storage",
      status: "FAIL",
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 2. Compiled dist/ bundle assets
  const distAssets = [
    "dist/src/server.js",
    "dist/src/worker.js",
    "dist/src/services/pdfValidatorRunner.mjs",
    "dist/src/prompts/sharedRules.md.njk",
    "dist/src/subjects/physics/constants.json",
    "dist/src/subjects/chemistry/atomicMasses.json",
  ];
  const missingDist: string[] = [];
  for (const rel of distAssets) {
    if (!(await checkExists(rel))) missingDist.push(rel);
  }
  results.push({
    name: "dist_bundle",
    status: missingDist.length === 0 ? "PASS" : "WARN",
    detail:
      missingDist.length === 0
        ? "All compiled server, worker, prompts & JSON assets present"
        : `Missing (run npm run build): ${missingDist.join(", ")}`,
  });

  // 3. Tesseract ben+eng check (for scanned OCR pages)
  try {
    const { stdout } = await execFileAsync("tesseract", ["--list-langs"], { timeout: 5000 });
    const hasBen = stdout.includes("ben");
    const hasEng = stdout.includes("eng");
    results.push({
      name: "tesseract_ocr",
      status: hasBen && hasEng ? "PASS" : "WARN",
      detail:
        hasBen && hasEng
          ? "Tesseract ben+eng available"
          : `Installed langs missing ben/eng (${stdout.trim().replace(/\s+/g, ",")})`,
    });
  } catch {
    results.push({
      name: "tesseract_ocr",
      status: "WARN",
      detail: "tesseract CLI not found on PATH (installed inside Docker image)",
    });
  }

  // 4. LLM API Key check
  results.push({
    name: "gemini_api_key",
    status: env.GEMINI_API_KEY.trim().length > 0 ? "PASS" : "WARN",
    detail:
      env.GEMINI_API_KEY.trim().length > 0
        ? "GEMINI_API_KEY configured"
        : "GEMINI_API_KEY not set (worker stops after Stage 1 PDF extraction)",
  });

  // 5. MongoDB Replica Set & Transactions
  if (skipDb) {
    results.push({ name: "mongodb", status: "WARN", detail: "Skipped via --skip-db" });
  } else {
    try {
      await connectDb();
      await withTransaction(async () => undefined);
      const activeSubjects = await subjectRepository.findAllActive();
      results.push({
        name: "mongodb",
        status: "PASS",
        detail: `Connected with transactions enabled; activeSubjects=${activeSubjects.length}`,
      });
      await disconnectDb();
    } catch (err) {
      results.push({
        name: "mongodb",
        status: "FAIL",
        detail: err instanceof Error ? err.message : String(err),
      });
      await disconnectDb().catch(() => undefined);
    }
  }

  for (const r of results) {
    console.log(`[${r.status}] ${r.name}: ${r.detail}`);
  }

  if (results.some((r) => r.status === "FAIL")) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
