import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dyxzCredential,
  dyxzRequest,
  dyxzScanResult,
  DyxzSdkError,
} from "./dyxzSdk";

afterEach(() => vi.useRealTimers());

describe("First Scene response adapter", () => {
  it.each([null, undefined, "", "waiting"])("keeps polling for %s", (value) => {
    expect(dyxzScanResult(value)).toEqual({ status: "waiting" });
  });

  it.each(["scaned", "scanned"])(
    "does not parse the %s state as a credential",
    (value) => {
      expect(dyxzScanResult(value)).toEqual({ status: "scanned" });
    },
  );

  it("accepts the QR result only after it contains member credentials", () => {
    expect(
      dyxzScanResult(
        JSON.stringify({
          token: "member-token",
          uid: "member-uid",
          mobile: "13800138000",
        }),
      ),
    ).toEqual({
      status: "complete",
      credential: { token: "member-token", uid: "member-uid" },
    });
  });

  it("extracts only the credential from the SMS result", () => {
    expect(
      dyxzCredential({
        Token: "sms-token",
        UserInfo: { Eszid: "uid", Mobile: "13800138000" },
      }),
    ).toEqual({ token: "sms-token", uid: "uid" });
  });

  it("normalizes the numeric Eszid returned after real QR confirmation", () => {
    expect(
      dyxzCredential({ Token: "member-token", UserInfo: { Eszid: 123456 } }),
    ).toEqual({ token: "member-token", uid: "123456" });
  });

  it("uses the stable MemberUid when SMS normalization puts username in Eszid", () => {
    expect(
      dyxzCredential({
        Token: "member-token",
        UserInfo: { Eszid: "member-login-name", MemberUid: "123456" },
      }),
    ).toEqual({ token: "member-token", uid: "123456" });
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    "rejects an invalid numeric member id: %s",
    (Eszid) => {
      expect(() =>
        dyxzCredential({ Token: "member-token", UserInfo: { Eszid } }),
      ).toThrow(DyxzSdkError);
    },
  );

  it.each([
    "expired",
    "not-json",
    "{}",
    { mobile: "13800138000" },
    [],
    { token: "token" },
  ])(
    "rejects missing credentials without leaking JSON parser errors: %s",
    (value) => {
      expect(() => dyxzScanResult(value)).toThrow(DyxzSdkError);
    },
  );

  it("times out SDK requests that never settle", async () => {
    vi.useFakeTimers();
    const result = expect(
      dyxzRequest(new Promise(() => {})),
    ).rejects.toBeInstanceOf(DyxzSdkError);
    await vi.advanceTimersByTimeAsync(15000);
    await result;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears the timeout after a successful SDK request", async () => {
    vi.useFakeTimers();
    expect(await dyxzRequest(Promise.resolve("ok"))).toBe("ok");
    expect(vi.getTimerCount()).toBe(0);
  });
});
