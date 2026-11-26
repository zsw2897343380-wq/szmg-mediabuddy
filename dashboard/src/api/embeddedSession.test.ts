import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./config", () => ({ getApiUrl: (path: string) => `/api${path}` }));
vi.mock("./desktopSession", () => ({
  isLocalDesktopUser: () => false,
  registerDeviceSession: vi.fn(),
  renewDesktopSession: vi.fn(),
}));
import {
  clearAuthToken,
  getAuthToken,
  request,
  setAuthToken,
  applyRenewedAccessToken,
  setActiveAgentId,
  getActiveAgentId,
} from "./request";
import { setEmbeddedToken, isDyxzEmbedded } from "./embeddedSession";
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setEmbeddedToken("");
  setActiveAgentId(null);
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/embed/dyxz");
});
describe("embedded session isolation", () => {
  it("does not send a management agent tunnel header from H5", async () => {
    window.history.replaceState(null, "", "/chat");
    setActiveAgentId("management-remote-agent");
    window.history.replaceState(null, "", "/embed/dyxz/experts");
    setAuthToken("app-user");
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response("{}", { headers: { "Content-Type": "application/json" } }),
      );
    await request("/agents/default", { method: "POST" });
    expect(fetch.mock.calls[0][1]?.headers).not.toHaveProperty(
      "X-Octop-Agent-Id",
    );
    expect(fetch.mock.calls[0][1]?.headers).toHaveProperty(
      "Authorization",
      "Bearer app-user",
    );
  });
  it.each([
    "/embed/dyxz",
    "/embed/dyxz/",
    "/embed/dyxz/experts",
    "/embed/dyxz/chat/a/t",
  ])("isolates credentials on %s", (path) => {
    localStorage.setItem("auth_token", "admin");
    window.history.replaceState(null, "", path);
    expect(isDyxzEmbedded()).toBe(true);
    expect(getAuthToken()).toBe("");
  });
  it.each(["/embed/dyxz-other", "/embed/dyxz2/skills", "/experts"])(
    "does not capture unrelated route %s",
    (path) => {
      window.history.replaceState(null, "", path);
      expect(isDyxzEmbedded()).toBe(false);
    },
  );
  it("keeps H5 agent selection separate from the management agent", () => {
    window.history.replaceState(null, "", "/chat");
    setActiveAgentId("admin-agent");
    window.history.replaceState(null, "", "/embed/dyxz/connectors");
    setActiveAgentId("app-agent");
    expect(getActiveAgentId()).toBe("app-agent");
    window.history.replaceState(null, "", "/chat");
    expect(getActiveAgentId()).toBe("admin-agent");
  });
  it("ignores an old account's renewal response after switching accounts", async () => {
    let resolve!: (r: Response) => void;
    vi.spyOn(globalThis, "fetch").mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    setAuthToken("old-user");
    const pending = request("/agents");
    setAuthToken("new-user");
    resolve(
      new Response("{}", {
        headers: { "X-Octop-Access-Token": "renewed-old-user" },
      }),
    );
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(getAuthToken()).toBe("new-user");
  });
  it("ignores management responses after navigation to the H5 shell", async () => {
    let resolve!: (r: Response) => void;
    vi.spyOn(globalThis, "fetch").mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    window.history.replaceState(null, "", "/agents");
    setAuthToken("admin");
    const pending = request("/agents");
    window.history.replaceState(null, "", "/embed/dyxz");
    setEmbeddedToken("app-user");
    resolve(
      new Response("{}", {
        headers: { "X-Octop-Access-Token": "renewed-admin" },
      }),
    );
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(getAuthToken()).toBe("app-user");
    expect(localStorage.getItem("auth_token")).toBe("admin");
  });
  it("never inherits a management session", () => {
    localStorage.setItem("auth_token", "admin");
    sessionStorage.setItem("auth_token", "browser-user");
    expect(getAuthToken()).toBe("");
    setAuthToken("app-user");
    expect(getAuthToken()).toBe("app-user");
    expect(localStorage.getItem("auth_token")).toBe("admin");
    expect(sessionStorage.getItem("auth_token")).toBe("browser-user");
  });
  it("clears and renews only the embedded credential", () => {
    localStorage.setItem("auth_token", "admin");
    setAuthToken("app-user");
    applyRenewedAccessToken(
      new Response(null, {
        headers: { "X-Octop-Access-Token": "renewed-app" },
      }),
    );
    expect(getAuthToken()).toBe("renewed-app");
    clearAuthToken();
    expect(getAuthToken()).toBe("");
    expect(localStorage.getItem("auth_token")).toBe("admin");
  });
  it("keeps a 401 on the embedded page and preserves management login", async () => {
    localStorage.setItem("auth_token", "admin");
    setAuthToken("app-user");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "AUTH_FAILED" } }), {
        status: 401,
      }),
    );
    await expect(request("/agents")).rejects.toThrow();
    expect(window.location.pathname).toBe("/embed/dyxz");
    expect(getAuthToken()).toBe("");
    expect(localStorage.getItem("auth_token")).toBe("admin");
  });
  it("continues using existing storage on management routes", () => {
    setEmbeddedToken("app-user");
    window.history.replaceState(null, "", "/login");
    setAuthToken("admin");
    expect(getAuthToken()).toBe("admin");
    expect(localStorage.getItem("auth_token")).toBe("admin");
  });
});
