import type { SessionInfo } from "./types";

const SESSION_KEYS = {
  token: "hotspot_workshop_token",
  user: "hotspot_workshop_user",
  expireAt: "hotspot_workshop_expire",
} as const;

let inMemory: Map<string, string> | null = null;

export function requireFreshSession() {
  clearSession();
  inMemory = new Map();
}

function readStorage(key: string): string {
  if (inMemory) return inMemory.get(key) ?? "";
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (inMemory) {
      inMemory.set(key, value);
      return;
    }
    window.localStorage.setItem(key, value);
  } catch {
    // 无痕模式或存储受限时静默降级，登录态仅在当前页面生命周期内有效。
  }
}

function removeStorage(key: string): void {
  try {
    if (inMemory) {
      inMemory.delete(key);
      return;
    }
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function clearSession(): void {
  removeStorage(SESSION_KEYS.token);
  removeStorage(SESSION_KEYS.user);
  removeStorage(SESSION_KEYS.expireAt);
}

export function saveSession(
  token: string,
  username: string,
  expireInSeconds: number,
): void {
  const expireAt = Date.now() + Math.max(expireInSeconds - 60, 30) * 1000;
  writeStorage(SESSION_KEYS.token, token);
  writeStorage(SESSION_KEYS.user, username);
  writeStorage(SESSION_KEYS.expireAt, String(expireAt));
}

export function getStoredToken(): string {
  const token = readStorage(SESSION_KEYS.token);
  const expireAt = Number(readStorage(SESSION_KEYS.expireAt) || "0");
  if (!token) return "";
  if (expireAt && expireAt <= Date.now()) {
    clearSession();
    return "";
  }
  return token;
}

export function getSessionInfo(
  apiBaseUrl: string,
  clientId: string,
): SessionInfo {
  const authenticated = Boolean(getStoredToken());
  return {
    authenticated,
    username: authenticated ? readStorage(SESSION_KEYS.user) : null,
    expire_in: null,
    base_url: apiBaseUrl,
    client_id: clientId,
    auto_login_available: false,
  };
}
