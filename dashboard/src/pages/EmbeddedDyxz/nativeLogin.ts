import { dyxzCredential, loadDyxzSdk } from "../Login/dyxzSdk";
import {
  nativeCredentialFields,
  type LoginDiagnosticReporter,
} from "./loginDiagnosticData";

export class NativeLoginError extends Error {
  reason: "outside" | "failed" | "timeout" | "cancelled" | "signedOut";
  constructor(reason: NativeLoginError["reason"]) {
    super(reason);
    this.reason = reason;
  }
}

// SDK 2.0.0 polls native login without exposing a cancellation API. Reuse the
// outstanding check after cancellation/timeout instead of opening another one.
let pendingCheck: Promise<unknown> | null = null;
export async function nativeCredential(
  signal: AbortSignal,
  options: {
    refresh?: boolean;
    silent?: boolean;
    onDiagnostic?: LoginDiagnosticReporter;
  } = {},
) {
  if (signal.aborted) throw new NativeLoginError("cancelled");
  const started = Date.now();
  const native = (async () => {
    const sdk = await loadDyxzSdk();
    if (signal.aborted) throw new NativeLoginError("cancelled");
    const state = sdk.LoginUtil.checkSilent();
    options.onDiagnostic?.("sdk.environment", {
      member_environment: sdk.CommonUtil.getEnv() === 0 ? "test" : "prod",
      env: state.env === "Y" ? "Y" : "N",
      login: state.login === true,
      ios: state.ios === true,
    });
    if (state.env !== "Y") throw new NativeLoginError("outside");
    if (options.silent && !state.login) throw new NativeLoginError("signedOut");
    if (!pendingCheck) {
      if (options.refresh) {
        // check() otherwise reuses the H5 member cache even when the native
        // token changed. Leave the app's getLoginToken and other storage intact.
        sdk.CommonUtil.clearLocalStorage("SKSJ_AccessToken");
        sdk.CommonUtil.clearLocalStorage("SKSJ_YszUserInfo");
        options.onDiagnostic?.("sdk.member_cache_cleared");
      }
      const check = Promise.resolve().then(() =>
        sdk.LoginUtil.check({ bmsLogin: false }),
      );
      pendingCheck = check;
      void check
        .finally(() => {
          if (pendingCheck === check) pendingCheck = null;
        })
        .catch(() => {});
    }
    options.onDiagnostic?.("native.check_start", {
      refresh: options.refresh === true,
    });
    return pendingCheck;
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: () => void = () => {};
  try {
    const result = await Promise.race([
      native,
      new Promise<never>((_, reject) => {
        abort = () => reject(new NativeLoginError("cancelled"));
        signal.addEventListener("abort", abort, { once: true });
        timer = setTimeout(
          () => reject(new NativeLoginError("timeout")),
          options.silent ? 15000 : 120000,
        );
      }),
    ]);
    if (signal.aborted) throw new NativeLoginError("cancelled");
    options.onDiagnostic?.("native.check_result", {
      elapsed_ms: Date.now() - started,
      ...nativeCredentialFields(result),
    });
    return dyxzCredential(result);
  } catch (error) {
    options.onDiagnostic?.("native.check_failed", {
      elapsed_ms: Date.now() - started,
      reason: error instanceof NativeLoginError ? error.reason : "sdk_error",
    });
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
