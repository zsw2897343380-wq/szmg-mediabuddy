import { env } from "@/config/env";
import { encryptLoginPayload } from "@/services/auth/crypto";
import {
  getSessionInfo,
  requireFreshSession,
  saveSession,
} from "@/services/auth/session";
import type { SessionInfo } from "@/services/auth/types";
import { ApiError } from "@/services/http/errors";

function readRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * 外部业务系统账号密码登录。
 * 登录请求不携带既有令牌，使用 RSA + AES 加密后直接发往网关。
 */
export async function loginWithPassword(
  username: string,
  password: string,
): Promise<SessionInfo> {
  const normalizedUsername = username.trim();
  const { bodyCipher, encryptKeyHeader } = encryptLoginPayload(
    {
      clientId: env.clientId,
      grantType: "password",
      username: normalizedUsername,
      password,
    },
    env.publicKey,
  );

  let response: Response;
  try {
    response = await fetch(`${env.apiBaseUrl}/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "encrypt-key": encryptKeyHeader,
        clientid: env.clientId,
      },
      body: bodyCipher,
    });
  } catch {
    throw new ApiError(0, "网络连接失败，请检查外部接口地址与跨域配置");
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  const record = readRecord(payload);
  const data = readRecord(record.data);
  const token = typeof data.access_token === "string" ? data.access_token : "";

  if (!response.ok || record.code !== 200 || !token) {
    const message =
      (typeof record.msg === "string" && record.msg) ||
      (response.status === 400 || response.status === 401
        ? "账号或密码错误"
        : `登录失败（HTTP ${response.status}）`);
    throw new ApiError(
      response.status,
      message,
      "NEWS_STUDIO_INVALID_CREDENTIALS",
    );
  }

  const expireIn = Number(data.expire_in) || 3600;
  saveSession(token, normalizedUsername, expireIn);
  return getSessionInfo(env.apiBaseUrl, env.clientId);
}

export async function initialSession(
  signal: AbortSignal,
): Promise<SessionInfo> {
  const current = () => getSessionInfo(env.apiBaseUrl, env.clientId);
  if (!env.useLocalDemo) return current();
  let required = true;
  try {
    const response = await fetch("/extensions/media-buddy/login-policy", {
      cache: "no-store",
      signal,
    });
    if (response.ok) required = (await response.json()).require_login !== false;
  } catch {
    // A missing policy must not allow a cached demo session.
  }
  signal.throwIfAborted();
  let grant: string | null = null;
  try {
    const key = "mediabuddy.session-grant";
    grant = window.sessionStorage?.getItem(key) ?? null;
    window.sessionStorage?.removeItem(key);
  } catch {
    // Storage may be disabled in the WebView.
  }
  if (required || grant) requireFreshSession();
  if (required) {
    return current();
  }
  const cached = current();
  if (cached.authenticated) return cached;
  return (await loginLocalDemo(signal, grant)) ?? current();
}

async function loginLocalDemo(
  signal: AbortSignal,
  grant: string | null,
): Promise<SessionInfo | null> {
  const response = await fetch("/extensions/media-buddy/session", {
    method: "POST",
    headers: grant ? { "X-Media-Grant": grant } : undefined,
    cache: "no-store",
    signal,
  });
  if (!response.ok) return null;
  const data = readRecord(await response.json());
  if (
    typeof data.access_token !== "string" ||
    !data.access_token ||
    typeof data.username !== "string"
  ) {
    return null;
  }
  if (signal.aborted) return null;
  saveSession(data.access_token, data.username, Number(data.expire_in) || 3600);
  return getSessionInfo(env.apiBaseUrl, env.clientId);
}
