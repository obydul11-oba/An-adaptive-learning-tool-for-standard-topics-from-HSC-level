import { Buffer } from "node:buffer";
import process from "node:process";
import * as mupdf from "mupdf";

function readAllStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on("data", (chunk) => chunks.push(chunk));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks)));
    process.stdin.on("error", reject);
  });
}

function inspectPdfObject(obj, visited, depth = 0) {
  if (!obj || depth > 8) return null;
  try {
    if (obj.isIndirect && obj.isIndirect()) {
      const num = obj.asIndirect();
      if (visited.has(num)) return null;
      visited.add(num);
      obj = obj.resolve();
    }
    if (!obj) return null;
    if (obj.isDictionary && obj.isDictionary()) {
      const len = obj.length;
      for (let i = 0; i < len; i++) {
        const key = obj.getKey(i)?.asName?.() ?? "";
        if (
          key === "JavaScript" ||
          key === "JS" ||
          key === "Launch" ||
          key === "EmbeddedFile" ||
          key === "EmbeddedFiles" ||
          key === "OpenAction"
        ) {
          return key;
        }
        const val = obj.getVal(i);
        if (key === "S" && val?.asName) {
          const actionType = val.asName();
          if (actionType === "JavaScript" || actionType === "Launch") {
            return actionType;
          }
        }
        const nested = inspectPdfObject(val, visited, depth + 1);
        if (nested) return nested;
      }
    } else if (obj.isArray && obj.isArray()) {
      const len = obj.length;
      for (let i = 0; i < len; i++) {
        const nested = inspectPdfObject(obj.get(i), visited, depth + 1);
        if (nested) return nested;
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function main() {
  const maxPages = Number(process.argv[2] || "80");
  const buffer = await readAllStdin();

  let doc;
  try {
    doc = mupdf.Document.openDocument(buffer, "application/pdf");
  } catch {
    process.stdout.write(JSON.stringify({ ok: false, code: "CORRUPT_PDF" }));
    return;
  }

  if (doc.needsPassword()) {
    process.stdout.write(JSON.stringify({ ok: false, code: "ENCRYPTED_PDF" }));
    return;
  }

  const pageCount = doc.countPages();
  if (pageCount <= 0 || pageCount > maxPages) {
    process.stdout.write(JSON.stringify({ ok: false, code: "TOO_MANY_PAGES", pageCount }));
    return;
  }

  const pdfDoc = doc.asPDF();
  if (pdfDoc) {
    const visited = new Set();
    const trailer = pdfDoc.getTrailer();
    const activeKey = inspectPdfObject(trailer, visited, 0);
    if (activeKey) {
      process.stdout.write(
        JSON.stringify({ ok: false, code: "ACTIVE_CONTENT_NOT_ALLOWED", detail: activeKey })
      );
      return;
    }

    // Also scan page annotations/actions
    for (let i = 0; i < pageCount; i++) {
      const pageObj = pdfDoc.findPage(i);
      const found = inspectPdfObject(pageObj, visited, 0);
      if (found) {
        process.stdout.write(
          JSON.stringify({ ok: false, code: "ACTIVE_CONTENT_NOT_ALLOWED", detail: found })
        );
        return;
      }
    }
  }

  process.stdout.write(JSON.stringify({ ok: true, pageCount }));
}

main().catch((err) => {
  process.stdout.write(
    JSON.stringify({ ok: false, code: "CORRUPT_PDF", message: String(err?.message ?? err) })
  );
});
