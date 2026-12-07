import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fileTypeFromBuffer } from "file-type";
import { env } from "../config/env.js";
import { Errors } from "../core/errors.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RUNNER_PATH = path.resolve(__dirname, "pdfValidatorRunner.mjs");

// In production (dist/), copy or resolve back to src/services if .mjs isn't copied by tsc
import fs from "node:fs";
function resolveRunnerPath(): string {
  if (fs.existsSync(RUNNER_PATH)) return RUNNER_PATH;
  return path.resolve(process.cwd(), "src/services/pdfValidatorRunner.mjs");
}

const ACTIVE_CONTENT_MARKERS = ["/JavaScript", "/JS ", "/JS\r", "/JS\n", "/Launch", "/EmbeddedFile", "/OpenAction"];

function hasRawActiveContentMarker(data: Buffer): boolean {
  const ascii = data.toString("latin1");
  return ACTIVE_CONTENT_MARKERS.some((marker) => ascii.includes(marker));
}

function runIsolatedPdfCheck(
  data: Buffer,
  maxPages: number,
  timeoutMs = 15000
): Promise<{ ok: boolean; code?: string; pageCount?: number; detail?: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [resolveRunnerPath(), String(maxPages)], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill("SIGKILL");
        reject(Errors.unprocessable("CORRUPT_PDF", "PDF যাচাই করতে সময়সীমা অতিক্রম করেছে।"));
      }
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));

    child.on("error", (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0 && stdoutChunks.length === 0) {
        resolve({ ok: false, code: "CORRUPT_PDF", detail: Buffer.concat(stderrChunks).toString("utf8") });
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(stdoutChunks).toString("utf8"));
        resolve(parsed);
      } catch {
        resolve({ ok: false, code: "CORRUPT_PDF" });
      }
    });

    child.stdin.write(data);
    child.stdin.end();
  });
}

export class PdfValidationService {
  async validate(data: Buffer, maxPages: number = env.MAX_PAGES): Promise<number> {
    // 1. Magic signature check (%PDF-)
    if (data.length < 5 || !data.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
      throw Errors.unsupportedMedia("NOT_A_PDF", "ফাইলটি বৈধ PDF নয় (ভুল স্বাক্ষর)।");
    }

    // 2. Content MIME sniffing via magic bytes
    const detected = await fileTypeFromBuffer(data);
    if (!detected || detected.mime !== "application/pdf") {
      throw Errors.unsupportedMedia("NOT_A_PDF", "ফাইলের ধরন PDF নয়।");
    }

    // 3. Fast raw stream/dictionary active-content guard before parsing
    if (hasRawActiveContentMarker(data)) {
      throw Errors.unprocessable(
        "ACTIVE_CONTENT_NOT_ALLOWED",
        "নিরাপত্তার কারণে JavaScript বা এমবেডেড ফাইলযুক্ত PDF গ্রহণযোগ্য নয়।"
      );
    }

    // 4. Isolated subprocess check for corruption, encryption, page count, and object-tree active content
    const result = await runIsolatedPdfCheck(data, maxPages);
    if (!result.ok) {
      switch (result.code) {
        case "ENCRYPTED_PDF":
          throw Errors.unprocessable(
            "ENCRYPTED_PDF",
            "পাসওয়ার্ড-সুরক্ষিত বা এনক্রিপ্টেড PDF প্রক্রিয়াকরণ করা যায় না।"
          );
        case "TOO_MANY_PAGES":
          throw Errors.unprocessable(
            "TOO_MANY_PAGES",
            `একটি অধ্যায়ে সর্বোচ্চ ${maxPages} পৃষ্ঠা থাকতে পারে।`,
            { pageCount: result.pageCount, maxPages }
          );
        case "ACTIVE_CONTENT_NOT_ALLOWED":
          throw Errors.unprocessable(
            "ACTIVE_CONTENT_NOT_ALLOWED",
            "নিরাপত্তার কারণে JavaScript বা সক্রিয় উপাদানযুক্ত PDF গ্রহণযোগ্য নয়।"
          );
        default:
          throw Errors.unprocessable(
            "CORRUPT_PDF",
            "PDF ফাইলটি ক্ষতিগ্রস্ত বা পঠনযোগ্য নয়।"
          );
      }
    }

    return result.pageCount ?? 1;
  }
}

export const pdfValidationService = new PdfValidationService();
