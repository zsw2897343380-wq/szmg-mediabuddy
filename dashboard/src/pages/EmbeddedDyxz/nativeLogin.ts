import { dyxzCredential, loadDyxzSdk } from "../Login/dyxzSdk";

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
  } = {},
) {
  if (signal.aborted) throw new NativeLoginError("cancelled");
  const native = (async () => {
    const sdk = await loadDyxzSdk();
    if (signal.aborted) throw new NativeLoginError("cancelled");
    const state = sdk.LoginUtil.checkSilent();
    if (state.env === "N") throw new NativeLoginError("outside");
    if (state.env !== "Y") throw new NativeLoginError("failed");
    if (!state.login) throw new NativeLoginError("signedOut");
    if (!pendingCheck) {
      if (options.refresh) {
        // check() otherwise reuses the H5 member cache even when the native
        // token changed. Leave the app's getLoginToken and other storage intact.
        sdk.CommonUtil.clearLocalStorage("SKSJ_AccessToken");
        sdk.CommonUtil.clearLocalStorage("SKSJ_YszUserInfo");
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
    return dyxzCredential(result);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
