import { documentApi } from "../api/document.api.js";
import { subjectApi } from "../api/subject.api.js";

const RETRYABLE_STATUSES = new Set(["FAILED", "NEEDS_REVIEW", "PARTIALLY_COMPLETED"]);

/**
 * Layer 2 (Domain): Subject catalog & document upload/lifecycle workflows.
 */
export const documentService = {
  async listSubjects() {
    const res = await subjectApi.list();
    return res?.items ?? [];
  },

  async uploadPdf({ file, subjectCode, title }) {
    if (!file) {
      throw new Error("অনুগ্রহ করে একটি PDF ফাইল নির্বাচন করুন।");
    }
    if (!subjectCode) {
      throw new Error("অনুগ্রহ করে একটি বিষয় নির্বাচন করুন।");
    }
    const maxBytes = 30 * 1024 * 1024;
    if (file.size > maxBytes) {
      throw new Error("ফাইলের আকার ৩০ মেগাবাইটের বেশি হতে পারবে না।");
    }
    return documentApi.upload({
      file,
      subjectCode,
      title: title?.trim() || undefined,
    });
  },

  async listDocuments({ limit = 20, cursor = null } = {}) {
    return documentApi.list({ limit, cursor });
  },

  canRetry(status) {
    return RETRYABLE_STATUSES.has(status);
  },

  canOpenChapter(doc) {
    return Boolean(
      doc.chapterId && (doc.status === "COMPLETED" || doc.status === "PARTIALLY_COMPLETED")
    );
  },

  retryDocument(docId) {
    return documentApi.retry(docId);
  },

  deleteDocument(docId) {
    return documentApi.remove(docId);
  },
};
