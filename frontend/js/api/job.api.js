import { apiRequest } from "./http.client.js";

/**
 * Layer 1 (Data): Processing job polling endpoint (/api/v1/jobs/*).
 */
export const jobApi = {
  getStatus(jobId) {
    return apiRequest(`/jobs/${encodeURIComponent(jobId)}`, { method: "GET" });
  },
};
