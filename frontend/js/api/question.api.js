import { apiRequest } from "./http.client.js";

/**
 * Layer 1 (Data): Question, solution, attempt, and report endpoints (/api/v1/questions/*).
 */
export const questionApi = {
  getById(questionId) {
    return apiRequest(`/questions/${encodeURIComponent(questionId)}`, { method: "GET" });
  },

  getSolution(questionId) {
    return apiRequest(`/questions/${encodeURIComponent(questionId)}/solution`, { method: "GET" });
  },

  recordAttempt(questionId, payload) {
    return apiRequest(`/questions/${encodeURIComponent(questionId)}/attempts`, {
      method: "POST",
      body: payload,
    });
  },

  report(questionId, reason) {
    return apiRequest(`/questions/${encodeURIComponent(questionId)}/report`, {
      method: "POST",
      body: { reason },
    });
  },
};
