import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DyxzSdk } from "./dyxzSdk";

const status = vi.hoisted(() => vi.fn());
vi.mock("../../api/modules/dyxz", () => ({ dyxzApi: { status } }));

beforeEach(() => {
  vi.resetModules();
  status.mockReset();
  localStorage.clear();
});
afterEach(() => {
  delete window.yszSdkUtils;
  vi.useRealTimers();
});

function installSdk() {
  const common = {
    setEnv: vi.fn(),
    getEnv: vi.fn(() => 0 as const),
    clearLocalStorage: vi.fn(),
  };
  window.yszSdkUtils = { CommonUtil: common } as unknown as DyxzSdk;
  return common;
}

describe("server-controlled First Scene SDK environment", () => {
  it.each([
    ["test", 0],
    ["prod", 1],
  ])("sets %s before returning the SDK", async (environment, expected) => {
    status.mockResolvedValue({ enabled: true, environment });
    const common = installSdk();
    localStorage.setItem("auth_token", "other-session");
    const { loadDyxzSdk } = await import("./dyxzSdk");
    const [first, second] = await Promise.all([loadDyxzSdk(), loadDyxzSdk()]);
    expect(first).toBe(second);
    expect(status).toHaveBeenCalledTimes(1);
    expect(common.setEnv).toHaveBeenCalledWith(expected);
    expect(common.clearLocalStorage.mock.calls).toEqual([
      ["SKSJ_AccessToken"],
      ["SKSJ_YszUserInfo"],
    ]);
    expect(localStorage.getItem("octop_dyxz_sdk_environment")).toBe(
      environment,
    );
    expect(localStorage.getItem("auth_token")).toBe("other-session");
  });

  it("keeps same-environment caches and clears caches after a switch", async () => {
    status.mockResolvedValue({ enabled: true, environment: "prod" });
    localStorage.setItem("octop_dyxz_sdk_environment", "prod");
    const common = installSdk();
    await (await import("./dyxzSdk")).loadDyxzSdk();
    expect(common.clearLocalStorage).not.toHaveBeenCalled();
    vi.resetModules();
    status.mockResolvedValue({ enabled: true, environment: "test" });
    await (await import("./dyxzSdk")).loadDyxzSdk();
    expect(common.clearLocalStorage).toHaveBeenCalledTimes(2);
  });

  it.each([
    { enabled: false, environment: "test" },
    { enabled: true, environment: "typo" },
    { enabled: true },
  ])(
    "does not silently use production when configuration is invalid",
    async (value) => {
      status.mockResolvedValue(value);
      const common = installSdk();
      const { loadDyxzSdk } = await import("./dyxzSdk");
      await expect(loadDyxzSdk()).rejects.toThrow();
      expect(common.setEnv).not.toHaveBeenCalled();
    },
  );

  it("allows retry after status is temporarily unavailable", async () => {
    status.mockRejectedValueOnce(new Error("offline"));
    const common = installSdk();
    const { loadDyxzSdk } = await import("./dyxzSdk");
    await expect(loadDyxzSdk()).rejects.toThrow("offline");
    expect(common.setEnv).not.toHaveBeenCalled();
    status.mockResolvedValue({ enabled: true, environment: "test" });
    await loadDyxzSdk();
    expect(common.setEnv).toHaveBeenCalledWith(0);
  });
});
