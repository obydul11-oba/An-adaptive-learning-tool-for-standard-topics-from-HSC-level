const ACCESS_KEY = "hsc_access_token";
const REFRESH_KEY = "hsc_refresh_token";
const USER_KEY = "hsc_user_summary";

/**
 * Layer 1 (Data): Persists JWT tokens and public user profile in browser storage.
 */
export const tokenStore = {
  getAccessToken() {
    return window.localStorage.getItem(ACCESS_KEY);
  },

  getRefreshToken() {
    return window.localStorage.getItem(REFRESH_KEY);
  },

  getUser() {
    const raw = window.localStorage.getItem(USER_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },

  saveSession({ user, accessToken, refreshToken }) {
    if (accessToken) window.localStorage.setItem(ACCESS_KEY, accessToken);
    if (refreshToken) window.localStorage.setItem(REFRESH_KEY, refreshToken);
    if (user) window.localStorage.setItem(USER_KEY, JSON.stringify(user));
  },

  clear() {
    window.localStorage.removeItem(ACCESS_KEY);
    window.localStorage.removeItem(REFRESH_KEY);
    window.localStorage.removeItem(USER_KEY);
  },
};
