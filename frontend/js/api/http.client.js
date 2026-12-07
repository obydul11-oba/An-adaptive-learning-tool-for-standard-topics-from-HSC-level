import { APP_CONFIG } from "../config/app.config.js";
import { tokenStore } from "./token.store.js";

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let inFlightRefresh = null;

async function refreshSessionTokens() {
  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    const refreshToken = tokenStore.getRefreshToken();
    if (!refreshToken) {
      tokenStore.clear();
      return false;
    }

    const res = await fetch(`${APP_CONFIG.API_BASE_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ refreshToken }),
    });

    if (!res.ok) {
      tokenStore.clear();
      return false;
    }

    const data = await res.json();
    tokenStore.saveSession(data);
    return true;
  })().finally(() => {
    inFlightRefresh = null;
  });

  return inFlightRefresh;
}

/**
 * Layer 1 (Data): Centralized REST client with Bearer token injection and single-flight refresh.
 */
export async function apiRequest(path, options = {}) {
  const {
    method = "GET",
    body,
    auth = true,
    retryOnUnauthorized = true,
    headers = {},
  } = options;

  const finalHeaders = { ...headers };
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;

  if (body !== undefined && !isFormData && !finalHeaders["Content-Type"]) {
    finalHeaders["Content-Type"] = "application/json";
  }

  if (auth) {
    const access = tokenStore.getAccessToken();
    if (access) {
      finalHeaders.Authorization = `Bearer ${access}`;
    }
  }

  const res = await fetch(`${APP_CONFIG.API_BASE_URL}${path}`, {
    method,
    headers: finalHeaders,
    credentials: "include",
    body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
  });

  if (
    res.status === 401 &&
    auth &&
    retryOnUnauthorized &&
    !path.startsWith("/auth/login") &&
    !path.startsWith("/auth/register") &&
    !path.startsWith("/auth/refresh")
  ) {
    const refreshed = await refreshSessionTokens();
    if (refreshed) {
      return apiRequest(path, { ...options, retryOnUnauthorized: false });
    }
  }

  const contentType = res.headers.get("content-type") ?? "";
  const payload = contentType.includes("application/json") ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    const errObj = payload?.error ?? {};
    throw new ApiError(
      res.status,
      errObj.code ?? "HTTP_ERROR",
      errObj.message ?? `অনুরোধ ব্যর্থ হয়েছে (${res.status})।`,
      errObj.details ?? null
    );
  }

  return payload;
}
