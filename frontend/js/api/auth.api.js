import { apiRequest } from "./http.client.js";

/**
 * Layer 1 (Data): Auth endpoint adapters (/api/v1/auth/*).
 */
export const authApi = {
  register({ email, password, displayName }) {
    return apiRequest("/auth/register", {
      method: "POST",
      auth: false,
      body: { email, password, displayName },
    });
  },

  login({ email, password }) {
    return apiRequest("/auth/login", {
      method: "POST",
      auth: false,
      body: { email, password },
    });
  },

  me() {
    return apiRequest("/auth/me", { method: "GET" });
  },

  logout() {
    return apiRequest("/auth/logout", { method: "POST" });
  },
};
