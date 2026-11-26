import { afterEach, expect, it, vi } from "vitest";
import { starterFixture } from "../../hooks/chatStarters.fixture";
vi.mock("../config", () => ({ getApiUrl: (path: string) => `/api${path}` }));
vi.mock("../request", () => ({ request: vi.fn() }));
import { chatStartersApi } from "./chatStarters";
afterEach(() => vi.unstubAllGlobals());
it("loads anonymous published content independently of login session rotation", async () => {
  const fetchMock = vi.fn(
    async () => new Response(JSON.stringify(starterFixture), { status: 200 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  expect(await chatStartersApi.published()).toEqual(starterFixture);
  expect(fetchMock).toHaveBeenCalledWith("/api/chat-starters", {
    cache: "no-store",
    credentials: "omit",
  });
});
it("surfaces a failed configuration request rather than rendering an empty success", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("", { status: 503 })),
  );
  await expect(chatStartersApi.published()).rejects.toThrow("503");
});
