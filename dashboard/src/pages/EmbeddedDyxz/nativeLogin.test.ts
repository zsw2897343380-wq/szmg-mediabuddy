import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const sdk = vi.hoisted(() => ({
  CommonUtil: { clearLocalStorage: vi.fn(), getEnv: () => 0 },
  LoginUtil: { check: vi.fn(), checkSilent: vi.fn() },
}));
vi.mock("../Login/dyxzSdk", async (original) => ({
  ...(await original<typeof import("../Login/dyxzSdk")>()),
  loadDyxzSdk: async () => sdk,
}));
import { nativeCredential } from "./nativeLogin";
const valid = { Token: "native-token", UserInfo: { MemberUid: 123 } };
beforeEach(() => {
  vi.clearAllMocks();
  sdk.LoginUtil.checkSilent.mockReturnValue({ env: "Y", login: true });
  sdk.LoginUtil.check.mockResolvedValue(valid);
});
afterEach(() => vi.useRealTimers());

describe("SDK 2.0.0 native login", () => {
  it("never opens native login during a signed-out entry check", async () => {
    sdk.LoginUtil.checkSilent.mockReturnValue({ env: "Y", login: false });
    await expect(
      nativeCredential(new AbortController().signal, { silent: true }),
    ).rejects.toMatchObject({ reason: "signedOut" });
    expect(sdk.LoginUtil.check).not.toHaveBeenCalled();
  });
  it("gets an existing native credential during a silent entry check", async () => {
    await expect(
      nativeCredential(new AbortController().signal, { silent: true }),
    ).resolves.toEqual({ token: "native-token", uid: "123" });
    expect(sdk.LoginUtil.check).toHaveBeenCalledOnce();
  });
  it("normalizes an already signed-in native member", async () => {
    expect(await nativeCredential(new AbortController().signal)).toEqual({
      token: "native-token",
      uid: "123",
    });
    expect(sdk.LoginUtil.check).toHaveBeenCalledWith({ bmsLogin: false });
    expect(sdk.CommonUtil.clearLocalStorage).not.toHaveBeenCalled();
  });
  it("refreshes only the SDK member cache before checking the native account again", async () => {
    await nativeCredential(new AbortController().signal, { refresh: true });
    expect(sdk.CommonUtil.clearLocalStorage.mock.calls).toEqual([
      ["SKSJ_AccessToken"],
      ["SKSJ_YszUserInfo"],
    ]);
    expect(
      sdk.CommonUtil.clearLocalStorage.mock.invocationCallOrder[1],
    ).toBeLessThan(sdk.LoginUtil.check.mock.invocationCallOrder[0]);
  });
  it("reports credential structure without disclosing values", async () => {
    const onDiagnostic = vi.fn();
    await nativeCredential(new AbortController().signal, { onDiagnostic });
    expect(onDiagnostic).toHaveBeenCalledWith("sdk.environment", {
      member_environment: "test",
      env: "Y",
      login: true,
      ios: false,
    });
    const report = JSON.stringify(onDiagnostic.mock.calls);
    expect(report).toContain("MemberUid_type");
    expect(report).not.toContain("native-token");
    expect(report).not.toContain('"123"');
  });
  it("invokes the same documented check for a signed-out app", async () => {
    sdk.LoginUtil.checkSilent.mockReturnValue({ env: "Y", login: false });
    await nativeCredential(new AbortController().signal);
    expect(sdk.LoginUtil.check).toHaveBeenCalledTimes(1);
  });
  it("does not open H5 SDK login outside the client", async () => {
    sdk.LoginUtil.checkSilent.mockReturnValue({ env: "N", login: true });
    await expect(
      nativeCredential(new AbortController().signal),
    ).rejects.toMatchObject({ reason: "outside" });
    expect(sdk.LoginUtil.check).not.toHaveBeenCalled();
  });
  it("does not open native login after cancellation during SDK loading", async () => {
    const controller = new AbortController();
    const promise = nativeCredential(controller.signal);
    controller.abort();
    await expect(promise).rejects.toMatchObject({ reason: "cancelled" });
    expect(sdk.LoginUtil.check).not.toHaveBeenCalled();
  });
  it("reuses a pending native login after cancellation, without sending late results", async () => {
    let resolve!: (value: unknown) => void;
    sdk.LoginUtil.check.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const controller = new AbortController();
    const first = nativeCredential(controller.signal);
    await Promise.resolve();
    await Promise.resolve();
    controller.abort();
    await expect(first).rejects.toMatchObject({ reason: "cancelled" });
    const second = nativeCredential(new AbortController().signal);
    resolve(valid);
    await expect(second).resolves.toEqual({
      token: "native-token",
      uid: "123",
    });
    expect(sdk.LoginUtil.check).toHaveBeenCalledTimes(1);
  });
  it("times out locally and does not duplicate SDK polling on retry", async () => {
    vi.useFakeTimers();
    let resolve!: (value: unknown) => void;
    sdk.LoginUtil.check.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const result = nativeCredential(new AbortController().signal);
    const assertion = expect(result).rejects.toMatchObject({
      reason: "timeout",
    });
    await vi.advanceTimersByTimeAsync(120001);
    await assertion;
    const retry = nativeCredential(new AbortController().signal);
    resolve(valid);
    await retry;
    expect(sdk.LoginUtil.check).toHaveBeenCalledTimes(1);
  });
  it("rejects missing member identity instead of trusting a phone", async () => {
    sdk.LoginUtil.check.mockResolvedValue({
      Token: "token",
      UserInfo: { Mobile: "13800138000" },
    });
    await expect(
      nativeCredential(new AbortController().signal),
    ).rejects.toThrow();
  });
  it("can retry a rejected native check", async () => {
    sdk.LoginUtil.check.mockRejectedValueOnce(false);
    await expect(nativeCredential(new AbortController().signal)).rejects.toBe(
      false,
    );
    await expect(
      nativeCredential(new AbortController().signal),
    ).resolves.toEqual({ token: "native-token", uid: "123" });
  });
});
