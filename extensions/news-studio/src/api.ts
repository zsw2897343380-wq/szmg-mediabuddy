const API_PREFIX = "/api/news-studio";
const AUTH_EVENT = "news-studio:auth-required";

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function getOctopToken(): string {
  return (
    localStorage.getItem("auth_token") ||
    sessionStorage.getItem("auth_token") ||
    ""
  );
}

function saveRenewedToken(token: string) {
  if (localStorage.getItem("auth_token") != null) {
    localStorage.setItem("auth_token", token);
  } else if (sessionStorage.getItem("auth_token") != null) {
    sessionStorage.setItem("auth_token", token);
  }
}

type QueryValue = string | number | boolean | null | undefined;

export function buildQuery(params: Record<string, QueryValue>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === null || value === undefined) return;
    const text = String(value).trim();
    if (!text) return;
    search.set(key, text);
  });
  const query = search.toString();
  return query ? `?${query}` : "";
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    authEvent?: boolean;
  } = {},
): Promise<T> {
  const token = getOctopToken();
  if (!token) {
    throw new ApiError(401, "请先登录 Octop 管理端", "OCTOP_LOGIN_REQUIRED");
  }
  const headers: Record<string, string> = {
    Accept: "application/json",
    Authorization: `Bearer ${token}`,
  };
  let body: string | undefined;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      method: options.method ?? "GET",
      headers,
      body,
    });
  } catch {
    throw new ApiError(0, "网络连接失败，请检查 Octop 服务是否可用");
  }

  const renewed = response.headers.get("X-Octop-Access-Token");
  if (renewed) saveRenewedToken(renewed);

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const record = (payload ?? {}) as Record<string, unknown>;
    const detail = (record.detail ?? {}) as Record<string, unknown>;
    const code =
      typeof detail.code === "string"
        ? detail.code
        : typeof record.code === "string"
          ? record.code
          : undefined;
    const message =
      (typeof detail.message === "string" && detail.message) ||
      (typeof record.message === "string" && record.message) ||
      (typeof record.msg === "string" && record.msg) ||
      `请求失败（HTTP ${response.status}）`;
    if (options.authEvent !== false && code === "NEWS_STUDIO_AUTH_REQUIRED") {
      window.dispatchEvent(new Event(AUTH_EVENT));
    }
    throw new ApiError(response.status, message, code);
  }
  return payload as T;
}

export function apiGet<T>(
  path: string,
  params: Record<string, QueryValue> = {},
  authEvent = true,
): Promise<T> {
  return apiRequest<T>(`${path}${buildQuery(params)}`, { authEvent });
}

export function apiPost<T>(
  path: string,
  body?: unknown,
  authEvent = true,
): Promise<T> {
  return apiRequest<T>(path, { method: "POST", body, authEvent });
}

export { AUTH_EVENT };

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "操作失败，请稍后重试";
}
