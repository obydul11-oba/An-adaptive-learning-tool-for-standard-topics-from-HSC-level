import { apiRequest } from "./http.client.js";

/**
 * Layer 1 (Data): Admin review queue & document LLM cost audit endpoints (/api/v1/admin/*).
 */
export const adminApi = {
  getReviewQueue({ status = "NEEDS_REVIEW", limit = 20, cursor = null } = {}) {
    const params = new URLSearchParams({ status, limit: String(limit) });
    if (cursor) params.set("cursor", cursor);
    return apiRequest(`/admin/review-queue?${params.toString()}`, { method: "GET" });
  },

  reviewQuestion(questionId, payload) {
    return apiRequest(`/admin/questions/${encodeURIComponent(questionId)}/review`, {
      method: "POST",
      body: payload,
    });
  },

  getDocumentRuns(documentId) {
    return apiRequest(`/admin/documents/${encodeURIComponent(documentId)}/runs`, {
      method: "GET",
    });
  },
};
