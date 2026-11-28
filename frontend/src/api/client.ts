import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import type { TokenResponse } from "../types";

const API_BASE = "/api";

/**
 * Absolute URL for a backend WebSocket, routed through the same origin so
 * the dev-server and nginx proxies can forward it. `/ws` is NOT under `/api`,
 * so it is used verbatim.
 */
export function buildWebSocketUrl(path: string, token: string): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}${path}?token=${encodeURIComponent(token)}`;
}

export const TOKEN_KEYS = {
  access: "documind.access_token",
  refresh: "documind.refresh_token",
  user: "documind.user",
} as const;

export function getStoredTokens(): { access: string | null; refresh: string | null } {
  return {
    access: localStorage.getItem(TOKEN_KEYS.access),
    refresh: localStorage.getItem(TOKEN_KEYS.refresh),
  };
}

export function storeSession(data: TokenResponse): void {
  localStorage.setItem(TOKEN_KEYS.access, data.access_token);
  localStorage.setItem(TOKEN_KEYS.refresh, data.refresh_token);
  storeUser(data.user);
}

export function storeUser(user: TokenResponse["user"]): void {
  localStorage.setItem(TOKEN_KEYS.user, JSON.stringify(user));
}

export function clearSession(): void {
  localStorage.removeItem(TOKEN_KEYS.access);
  localStorage.removeItem(TOKEN_KEYS.refresh);
  localStorage.removeItem(TOKEN_KEYS.user);
}

export function apiErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const detail = (error.response?.data as { detail?: unknown } | undefined)?.detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) {
      const messages = detail
        .map((item) =>
          typeof item === "object" && item !== null && "msg" in item
            ? String((item as { msg?: unknown }).msg ?? "Invalid value")
            : String(item),
        )
        .filter(Boolean);
      if (messages.length > 0) return messages.join("; ");
    }
    const status = error.response?.status;
    if (detail == null && (status === 502 || status === 503 || status === 504)) {
      return "The AI is taking longer than usual. Please try again.";
    }
  }
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Please try again.";
}

export function apiErrorStatus(error: unknown): number | null {
  if (axios.isAxiosError(error)) return error.response?.status ?? null;
  return null;
}

export const api = axios.create({ baseURL: API_BASE });

let refreshPromise: Promise<string> | null = null;

api.interceptors.request.use((config) => {
  const { access } = getStoredTokens();
  if (access) {
    config.headers.Authorization = `Bearer ${access}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as
      | (InternalAxiosRequestConfig & { _retried?: boolean })
      | undefined;
    const { refresh } = getStoredTokens();
    const url = original?.url ?? "";
    const isAuthRequest =
      url.includes("/auth/login") ||
      url.includes("/auth/refresh") ||
      url.includes("/auth/signup");

    if (error.response?.status === 401 && original && !isAuthRequest) {
      if (refresh && !original._retried) {
        original._retried = true;
        try {
          if (!refreshPromise) {
            refreshPromise = axios
              .post<TokenResponse>(`${API_BASE}/auth/refresh`, {
                refresh_token: refresh,
              })
              .then((res) => {
                storeSession(res.data);
                return res.data.access_token;
              })
              .finally(() => {
                refreshPromise = null;
              });
          }
          const access = await refreshPromise;
          original.headers.Authorization = `Bearer ${access}`;
          return api(original);
        } catch {
          clearSession();
          window.location.href = "/login";
          return Promise.reject(error);
        }
      }
      clearSession();
      window.location.href = "/login";
      return Promise.reject(error);
    }
    return Promise.reject(error);
  },
);
