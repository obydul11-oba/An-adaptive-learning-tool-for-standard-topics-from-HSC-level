import { apiRequest } from "./http.client.js";

/**
 * Layer 1 (Data): Student mastery & progress endpoint (/api/v1/students/me/progress).
 */
export const progressApi = {
  getMyProgress() {
    return apiRequest("/students/me/progress", { method: "GET" });
  },
};
