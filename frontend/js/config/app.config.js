/**
 * Cross-cutting frontend runtime configuration.
 * Automatically targets local Express port 8000 during dev, or same-origin /api/v1 behind Caddy.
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
  }
  return "/api/v1";
}

export const APP_CONFIG = Object.freeze({
  API_BASE_URL: resolveApiBaseUrl(),
  POLL_INTERVAL_MS: 2000,
});
