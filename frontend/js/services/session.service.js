import { authApi } from "../api/auth.api.js";
import { tokenStore } from "../api/token.store.js";

/**
 * Layer 2 (Domain): Session lifecycle, registration, login, and role inspection.
 * Never manipulates DOM directly.
 */
export const sessionService = {
  getAccessToken() {
    return tokenStore.getAccessToken();
  },

  getUser() {
    return tokenStore.getUser();
  },

  isAuthenticated() {
    return Boolean(tokenStore.getAccessToken());
  },

  isAdmin() {
    return tokenStore.getUser()?.role === "ADMIN";
  },

  async login(email, password) {
    const data = await authApi.login({ email, password });
    tokenStore.saveSession(data);
    return data.user;
  },

  async register(email, password, displayName) {
    const data = await authApi.register({ email, password, displayName });
    tokenStore.saveSession(data);
    return data.user;
  },

  async refreshProfile() {
    if (!tokenStore.getAccessToken()) return null;
    try {
      const user = await authApi.me();
      tokenStore.saveSession({ user });
      return user;
    } catch {
      tokenStore.clear();
      return null;
    }
  },

  async logout() {
    try {
      if (tokenStore.getAccessToken()) {
        await authApi.logout();
      }
    } finally {
      tokenStore.clear();
    }
  },
};
