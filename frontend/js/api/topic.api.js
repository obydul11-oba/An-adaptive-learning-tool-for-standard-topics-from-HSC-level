import { apiRequest } from "./http.client.js";

/**
 * Layer 1 (Data): Topic detail & verified questions endpoints (/api/v1/topics/*).
 */
export const topicApi = {
  getDetail(topicId) {
    return apiRequest(`/topics/${encodeURIComponent(topicId)}`, { method: "GET" });
  },

  getQuestions(topicId, { tier = "", type = "", limit = 20, cursor = null } = {}) {
    const params = new URLSearchParams({ limit: String(limit) });
    if (tier) params.set("tier", tier);
    if (type) params.set("type", type);
    if (cursor) params.set("cursor", cursor);
    return apiRequest(`/topics/${encodeURIComponent(topicId)}/questions?${params.toString()}`, {
      method: "GET",
    });
  },
};
