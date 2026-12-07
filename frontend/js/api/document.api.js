import { apiRequest } from "./http.client.js";

/**
 * Layer 1 (Data): Document upload and lifecycle endpoints (/api/v1/documents/*).
 */
export const documentApi = {
  upload({ file, subjectCode, title }) {
    const form = new FormData();
    form.append("file", file);
    form.append("subjectCode", subjectCode);
    if (title) form.append("title", title);

    return apiRequest("/documents/upload", {
      method: "POST",
      body: form,
    });
  },

  list({ limit = 20, cursor = null } = {}) {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) params.set("cursor", cursor);
    return apiRequest(`/documents?${params.toString()}`, { method: "GET" });
  },

  getById(docId) {
    return apiRequest(`/documents/${encodeURIComponent(docId)}`, { method: "GET" });
  },

  retry(docId) {
    return apiRequest(`/documents/${encodeURIComponent(docId)}/retry`, { method: "POST" });
  },

  remove(docId) {
    return apiRequest(`/documents/${encodeURIComponent(docId)}`, { method: "DELETE" });
  },
};
