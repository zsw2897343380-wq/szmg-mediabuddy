import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/services/auth/crypto", () => ({ encryptLoginPayload: vi.fn() }));
vi.mock("@/config/env", () => ({
  env: { useLocalDemo: true, apiBaseUrl: "/gateway", clientId: "test" },
}));

const request = vi.fn();
beforeEach(() => {
  vi.resetModules();
  request.mockReset();
  const entries = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    },
  });
  vi.stubGlobal("fetch", request);
});
afterEach(() => vi.unstubAllGlobals());

it("uses the local session by default and rechecks policy before reusing it", async () => {
  const { initialSession } = await import("./auth.api");
  request
    .mockResolvedValueOnce(Response.json({ require_login: false }))
    .mockResolvedValueOnce(
      Response.json({ access_token: "token", username: "demo" }),
    )
    .mockResolvedValueOnce(Response.json({ require_login: false }));
  const signal = new AbortController().signal;
  expect((await initialSession(signal)).username).toBe("demo");
  expect((await initialSession(signal)).authenticated).toBe(true);
  expect(request.mock.calls.map((call) => call[0])).toEqual([
    "/extensions/media-buddy/login-policy",
    "/extensions/media-buddy/session",
    "/extensions/media-buddy/login-policy",
  ]);
});

it.each([true, null])(
  "avoids cached credentials and demo exchange when policy requires login or fails (%s)",
  async (policy) => {
    const { initialSession } = await import("./auth.api");
    const { saveSession, getStoredToken } =
      await import("@/services/auth/session");
    saveSession("old", "demo", 3600);
    request.mockResolvedValueOnce(
      policy
        ? Response.json({ require_login: true })
        : new Response(null, { status: 503 }),
    );
    expect(
      (await initialSession(new AbortController().signal)).authenticated,
    ).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
    saveSession("manual", "reader", 3600);
    expect(getStoredToken()).toBe("manual");
    expect(window.localStorage.getItem("hotspot_workshop_token")).toBeNull();
  },
);
