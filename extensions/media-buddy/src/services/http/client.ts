import { env } from "@/config/env";
import { clearSession, getStoredToken } from "@/services/auth/session";
import type { QueryParams } from "@/shared/types/api";
import { ApiError } from "./errors";
import { buildQuery } from "./query";

/** 登录态失效时在 window 上广播的事件名，由 AuthProvider 订阅。 */
export const AUTH_REQUIRED_EVENT = "hotspot-workshop:auth-required";

interface RequestOptions {
  method?: string;
  body?: unknown;
  /** 为 false 时不广播登录失效事件（用于静默探测等场景）。 */
  authEvent?: boolean;
}

function getRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    Accept: "application/json",
    clientid: env.clientId,
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  let body: string | undefined;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(`${env.apiBaseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      body,
    });
  } catch {
    throw new ApiError(0, "网络连接失败，请检查外部接口地址与跨域配置");
  }

  const payload = await readJson(response);
  const record = getRecord(payload);
  const unauthorized = !response.ok || record.code === 401;

  if (!unauthorized) {
    return payload as T;
  }

  const detail = getRecord(record.detail);
  const code =
    response.status === 401 || record.code === 401
      ? "NEWS_STUDIO_AUTH_REQUIRED"
      : typeof detail.code === "string"
        ? detail.code
        : typeof record.code === "string"
          ? record.code
          : undefined;
  const message =
    (typeof detail.message === "string" && detail.message) ||
    (typeof record.message === "string" && record.message) ||
    (typeof record.msg === "string" && record.msg) ||
    `请求失败（HTTP ${response.status}）`;

  if (code === "NEWS_STUDIO_AUTH_REQUIRED") {
    clearSession();
    if (options.authEvent !== false) {
      window.dispatchEvent(new Event(AUTH_REQUIRED_EVENT));
    }
    throw new ApiError(401, "登录已失效，请重新登录", code);
  }

  throw new ApiError(response.status, message, code);
}

export function apiGet<T>(path: string, params: QueryParams = {}, authEvent = true): Promise<T> {
  return apiRequest<T>(`${path}${buildQuery(params)}`, { authEvent });
}

export function apiPost<T>(path: string, body?: unknown, authEvent = true): Promise<T> {
  return apiRequest<T>(path, { method: "POST", body, authEvent });
}

export { buildQuery };
