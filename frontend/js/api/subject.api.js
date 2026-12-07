import { apiRequest } from "./http.client.js";

/**
 * Layer 1 (Data): Subject catalog endpoint (/api/v1/subjects).
 */
export const subjectApi = {
  list() {
    return apiRequest("/subjects", { method: "GET" });
  },
};
