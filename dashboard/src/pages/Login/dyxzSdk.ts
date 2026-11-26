import { dyxzApi } from "../../api/modules/dyxz";

const SDK_URL =
  "https://gh5tc-cos.mp.sztv.com.cn/ysz_web_static/ysz-sdk-utils/2.0.0/yszsdk.min.js";

interface ScanResult {
  code: number;
  token: string;
  type: string;
  data: unknown;
}

interface SdkResponse {
  status: string;
  msg?: string;
  data?: unknown;
}

export interface DyxzSdk {
  CommonUtil: {
    clearLocalStorage: (key: string) => void;
    setEnv: (environment: 0 | 1) => void;
    getEnv: () => 0 | 1;
  };
  AuthUtil: {
    getCaptchaRequired: (options: {
      mobile: string;
      verifyType: "sms";
    }) => Promise<SdkResponse & { imageCaptchaRequired?: boolean | number }>;
    fCCI: () => Promise<
      SdkResponse & { data?: { captchaKey: string; imageBase64: string } }
    >;
    sendYSMS: (options: {
      mobile: string;
      verifyCode: string;
      captchaKey: string;
    }) => Promise<SdkResponse>;
    loginYSMS: (options: {
      mobile: string;
      code: string;
      bl: false;
    }) => Promise<SdkResponse>;
  };
  LoginUtil: {
    check: (options?: { bmsLogin?: boolean }) => Promise<unknown>;
    checkSilent: () => { env: "Y" | "N"; login: boolean; ios: boolean };
    scanLogin: (options: { mustcheck: boolean }) => Promise<ScanResult>;
    scanCheckLogin: (options: {
      token: string;
    }) => Promise<{ code: number; data: unknown }>;
  };
}

declare global {
  interface Window {
    yszSdkUtils?: DyxzSdk;
  }
}

let pending: Promise<DyxzSdk> | undefined;
let configured: Promise<DyxzSdk> | undefined;

export class DyxzSdkError extends Error {}

/** The published SDK leaves some failed HTTP requests pending indefinitely. */
export async function dyxzRequest<T>(request: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DyxzSdkError()), 15000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function loadDyxzSdk(): Promise<DyxzSdk> {
  if (configured) return configured;
  configured = (async () => {
    const status = await dyxzRequest(dyxzApi.status());
    if (!status.enabled || !["test", "prod"].includes(status.environment))
      throw new DyxzSdkError();
    const sdk = await loadScript();
    sdk.CommonUtil.setEnv(status.environment === "test" ? 0 : 1);
    // SDK member caches do not distinguish test/prod. Keep only a non-secret
    // environment marker, and discard untagged/other-environment credentials.
    const marker = "octop_dyxz_sdk_environment";
    if (localStorage.getItem(marker) !== status.environment) {
      sdk.CommonUtil.clearLocalStorage("SKSJ_AccessToken");
      sdk.CommonUtil.clearLocalStorage("SKSJ_YszUserInfo");
      localStorage.setItem(marker, status.environment);
    }
    return sdk;
  })().catch((error: unknown) => {
    configured = undefined;
    throw error;
  });
  return configured;
}

function loadScript(): Promise<DyxzSdk> {
  if (window.yszSdkUtils) return Promise.resolve(window.yszSdkUtils);
  if (pending) return pending;
  pending = new Promise<DyxzSdk>((resolve, reject) => {
    const script = document.createElement("script");
    const timer = window.setTimeout(fail, 20000);
    function fail() {
      window.clearTimeout(timer);
      script.remove();
      pending = undefined;
      reject(new DyxzSdkError());
    }
    script.src = SDK_URL;
    script.async = true;
    script.onerror = fail;
    script.onload = () => {
      window.clearTimeout(timer);
      if (window.yszSdkUtils) resolve(window.yszSdkUtils);
      else fail();
    };
    document.head.append(script);
  });
  return pending;
}

/** Normalize the SDK's SMS and scan responses. No client phone is sent to Octop. */
export function dyxzCredential(value: unknown): { token: string; uid: string } {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new DyxzSdkError();
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new DyxzSdkError();
  const data = parsed as Record<string, unknown>;
  const info = data.UserInfo as Record<string, unknown> | undefined;
  const token = data.Token ?? data.token;
  // SMS normalization may replace Eszid with username; MemberUid remains userid.
  const rawUid = info?.MemberUid || info?.Eszid || data.uid || data.username;
  const uid =
    typeof rawUid === "number" && Number.isSafeInteger(rawUid) && rawUid > 0
      ? String(rawUid)
      : rawUid;
  if (typeof token !== "string" || !token || typeof uid !== "string" || !uid) {
    throw new DyxzSdkError();
  }
  return { token, uid };
}

export function dyxzScanResult(
  value: unknown,
):
  | { status: "waiting" | "scanned" }
  | { status: "complete"; credential: { token: string; uid: string } } {
  if (value == null || value === "" || value === "waiting")
    return { status: "waiting" };
  if (value === "scaned" || value === "scanned") return { status: "scanned" };
  return { status: "complete", credential: dyxzCredential(value) };
}
