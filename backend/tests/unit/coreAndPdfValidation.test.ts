import * as mupdf from "mupdf";
import { describe, expect, it } from "vitest";
import { AppError } from "../../src/core/errors.js";
import {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} from "../../src/core/jwt.js";
import { assertPasswordStrength, hashPassword, verifyPassword } from "../../src/core/password.js";
import { pdfValidationService } from "../../src/services/pdfValidation.service.js";

function buildTestPdf(pageCount = 1): Buffer {
  const doc = new mupdf.PDFDocument();
  for (let i = 0; i < pageCount; i++) {
    const page = doc.addPage([0, 0, 595, 842], 0, doc.newDictionary(), "");
    doc.insertPage(-1, page);
  }
  const buf = doc.saveToBuffer("compress");
  return Buffer.from(buf.asUint8Array());
}

describe("Core security & PDF validation", () => {
  it("enforces password strength and verifies Argon2id hashes", async () => {
    expect(() => assertPasswordStrength("short")).toThrow(AppError);
    expect(() => assertPasswordStrength("password123")).toThrow(AppError);
    expect(() => assertPasswordStrength("onlyletters")).toThrow(AppError);

    expect(() => assertPasswordStrength("StrongPass2026!")).not.toThrow();
    const hash = await hashPassword("StrongPass2026!");
    expect(await verifyPassword(hash, "StrongPass2026!")).toBe(true);
    expect(await verifyPassword(hash, "WrongPass2026!")).toBe(false);
  });

  it("signs and verifies access and refresh JWTs", () => {
    const access = signAccessToken("user123", "STUDENT", 2);
    const decodedAccess = verifyAccessToken(access);
    expect(decodedAccess.sub).toBe("user123");
    expect(decodedAccess.role).toBe("STUDENT");
    expect(decodedAccess.tokenVersion).toBe(2);

    const { token: refresh } = signRefreshToken("user123", 2);
    const decodedRefresh = verifyRefreshToken(refresh);
    expect(decodedRefresh.sub).toBe("user123");
    expect(decodedRefresh.type).toBe("refresh");

    expect(() => verifyAccessToken(refresh)).toThrow(AppError);
  });

  it("rejects non-PDF files, corrupt PDFs, active-content PDFs, and oversized page counts", async () => {
    await expect(pdfValidationService.validate(Buffer.from("hello world"))).rejects.toMatchObject({
      code: "NOT_A_PDF",
      statusCode: 415,
    });

    await expect(
      pdfValidationService.validate(Buffer.from("%PDF-1.4\nnot really a valid pdf body"))
    ).rejects.toMatchObject({
      code: "CORRUPT_PDF",
      statusCode: 422,
    });

    const jsPdf = Buffer.from("%PDF-1.4\n1 0 obj\n<< /JavaScript (alert(1)) >>\nendobj\n%%EOF");
    await expect(pdfValidationService.validate(jsPdf)).rejects.toMatchObject({
      code: "ACTIVE_CONTENT_NOT_ALLOWED",
      statusCode: 422,
    });

    const threePagePdf = buildTestPdf(3);
    await expect(pdfValidationService.validate(threePagePdf, 2)).rejects.toMatchObject({
      code: "TOO_MANY_PAGES",
      statusCode: 422,
    });
  });

  it("accepts a valid PDF and returns exact page count", async () => {
    const validPdf = buildTestPdf(2);
    const pages = await pdfValidationService.validate(validPdf, 80);
    expect(pages).toBe(2);
  });
});
