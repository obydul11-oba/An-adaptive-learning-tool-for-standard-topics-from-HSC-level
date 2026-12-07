import { apiRequest } from "./http.client.js";

/**
 * Layer 1 (Data): Chapter analysis & topic listing endpoints (/api/v1/chapters/*).
 */
export const chapterApi = {
  getAnalysis(chapterId) {
    return apiRequest(`/chapters/${encodeURIComponent(chapterId)}/analysis`, { method: "GET" });
  },

  getTopics(chapterId) {
    return apiRequest(`/chapters/${encodeURIComponent(chapterId)}/topics`, { method: "GET" });
  },
};
