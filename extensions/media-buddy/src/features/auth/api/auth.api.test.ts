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
    location: { search: "" },
    localStorage: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    },
  });
  vi.stubGlobal("fetch", request);
});
afterEach(() => vi.unstubAllGlobals());

it("validates direct dashboard visits and never reuses cached business sessions", async () => {
  const { initialSession } = await import("./auth.api");
  window.localStorage.setItem("auth_token", "dashboard");
  request
    .mockResolvedValueOnce(Response.json({ require_login: false }))
    .mockResolvedValueOnce(Response.json({ grant: "once" }))
    .mockResolvedValueOnce(
      Response.json({ access_token: "token", username: "demo" }),
    )
    .mockResolvedValueOnce(Response.json({ require_login: false }));
  const signal = new AbortController().signal;
  expect((await initialSession(signal)).username).toBe("demo");
  expect(request.mock.calls[1][0]).toBe("/api/media-buddy/session-grant");
  expect(request.mock.calls[2][1].headers).toEqual({ "X-Media-Grant": "once" });
  window.localStorage.removeItem("auth_token");
  expect((await initialSession(signal)).authenticated).toBe(false);
  expect(request).toHaveBeenCalledTimes(4);
});
it.each(["?chat=embedded", "?picker=1"])(
  "never borrows dashboard login for %s",
  async (search) => {
    const { initialSession } = await import("./auth.api");
    window.location.search = search;
    window.localStorage.setItem("auth_token", "dashboard");
    request.mockResolvedValueOnce(Response.json({ require_login: false }));
    expect(
      (await initialSession(new AbortController().signal)).authenticated,
    ).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
  },
);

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

it.each([false, true])(
  "consumes remote grants only for automatic sessions (required=%s)",
  async (required) => {
    const { initialSession } = await import("./auth.api");
    const { getStoredToken, saveSession } =
      await import("@/services/auth/session");
    const storage = new Map([["mediabuddy.session-grant", "once"]]);
    Object.assign(window, {
      sessionStorage: {
        getItem: (k: string) => storage.get(k),
        removeItem: (k: string) => storage.delete(k),
      },
    });
    saveSession("previous", "old", 3600);
    request
      .mockResolvedValueOnce(Response.json({ require_login: required }))
      .mockResolvedValueOnce(
        Response.json({ access_token: "remote", username: "demo" }),
      );
    const result = await initialSession(new AbortController().signal);
    expect(storage.size).toBe(0);
    expect(result.authenticated).toBe(!required);
    expect(request).toHaveBeenCalledTimes(required ? 1 : 2);
    if (!required)
      expect(request.mock.calls[1][1].headers).toEqual({
        "X-Media-Grant": "once",
      });
    expect(getStoredToken()).toBe(required ? "" : "remote");
    expect(window.localStorage.getItem("hotspot_workshop_token")).toBeNull();
  },
);
