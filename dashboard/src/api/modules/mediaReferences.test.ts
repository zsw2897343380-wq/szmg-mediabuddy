import { afterEach, expect, it, vi } from "vitest";
import { getAuthToken, request } from "../request";
import { prepareMediaSession } from "./mediaReferences";

vi.mock("../request", () => ({
  request: vi.fn(),
  getAuthToken: vi.fn(() => "signed-in"),
}));
const key = "mediabuddy.session-grant";
afterEach(() => {
  sessionStorage.removeItem(key);
  vi.clearAllMocks();
});

it("keeps the one-time grant in this tab only", async () => {
  vi.mocked(request).mockResolvedValueOnce({ grant: "once" });
  await prepareMediaSession();
  expect(request).toHaveBeenCalledWith("/media-buddy/session-grant", {
    method: "POST",
    cache: "no-store",
  });
  expect(sessionStorage.getItem(key)).toBe("once");
  expect(localStorage.getItem(key)).toBeNull();
});
it("discards any previous grant on manual sign-in or failure", async () => {
  sessionStorage.setItem(key, "old");
  vi.mocked(request).mockResolvedValueOnce({ grant: null });
  await prepareMediaSession();
  expect(sessionStorage.getItem(key)).toBeNull();
  sessionStorage.setItem(key, "old");
  vi.mocked(request).mockRejectedValueOnce(new Error("offline"));
  await expect(prepareMediaSession()).rejects.toThrow("offline");
  expect(sessionStorage.getItem(key)).toBeNull();
});

it("clears stale grants without triggering a login redirect for guests", async () => {
  sessionStorage.setItem(key, "old");
  vi.mocked(getAuthToken).mockReturnValueOnce("");
  await prepareMediaSession();
  expect(sessionStorage.getItem(key)).toBeNull();
  expect(request).not.toHaveBeenCalled();
});
