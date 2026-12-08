const PROD_API_BASE_URL = "https://bengali-learning-backend.onrender.com/api/v1";

/**
 * Cross-cutting frontend runtime configuration.
 * Uses local Express port 8000 during local dev, or your deployed Render backend URL on Vercel.
 */
function resolveApiBaseUrl() {
  if (typeof window !== "undefined" && window.__APP_CONFIG__?.apiBaseUrl) {
    return window.__APP_CONFIG__.apiBaseUrl.replace(/\/+$/, "");
  }
  if (typeof window !== "undefined" && window.location?.protocol?.startsWith("http")) {
    const { hostname, port } = window.location;
    if ((hostname === "localhost" || hostname === "127.0.0.1") && port && port !== "8000" && port !== "80") {
      return `http://${hostname}:8000/api/v1`;
    }
    if (hostname !== "localhost" && hostname !== "127.0.0.1") {
      return PROD_API_BASE_URL;
    }
  }
  return "/api/v1";
}

export const APP_CONFIG = Object.freeze({
  API_BASE_URL: resolveApiBaseUrl(),
  POLL_INTERVAL_MS: 2000,
});
