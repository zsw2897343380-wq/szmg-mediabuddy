import { dyxzCredential, loadDyxzSdk } from "../Login/dyxzSdk";

export class NativeLoginError extends Error {
  reason: "outside" | "failed" | "timeout" | "cancelled";
  constructor(reason: "outside" | "failed" | "timeout" | "cancelled") {
    super(reason);
    this.reason = reason;
  }
}

// SDK 2.0.0 polls native login without exposing a cancellation API. Reuse the
// outstanding check after cancellation/timeout instead of opening another one.
let pendingCheck: Promise<unknown> | null = null;
export async function nativeCredential(signal: AbortSignal) {
  if (signal.aborted) throw new NativeLoginError("cancelled");
  const native = (async () => {
    const sdk = await loadDyxzSdk();
    if (signal.aborted) throw new NativeLoginError("cancelled");
    if (sdk.LoginUtil.checkSilent().env !== "Y")
      throw new NativeLoginError("outside");
    if (!pendingCheck) {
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
          120000,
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
