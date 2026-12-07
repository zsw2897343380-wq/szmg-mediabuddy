import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  requestBlob: vi.fn(),
  requestUpload: vi.fn(),
}));
vi.mock("../request", () => mocks);
import { libraryApi } from "./library";

beforeEach(() => vi.clearAllMocks());

describe("library API", () => {
  it("encodes search, pagination and favorite filters without a null parent", () => {
    const controller = new AbortController();
    void libraryApi.list(
      {
        parent_id: null,
        q: "design & notes",
        favorite: true,
        limit: 50,
        offset: 50,
      },
      controller.signal,
    );
    const [url, options] = mocks.request.mock.calls[0];
    const query = new URLSearchParams(String(url).split("?")[1]);
    expect(query.get("q")).toBe("design & notes");
    expect(query.get("favorite")).toBe("true");
    expect(query.get("offset")).toBe("50");
    expect(query.has("parent_id")).toBe(false);
    expect(options.signal).toBe(controller.signal);
  });

  it("uploads the original file and selected parent as multipart data", () => {
    const file = new File(["text"], "notes.txt", { type: "text/plain" });
    const progress = vi.fn();
    void libraryApi.upload(file, "folder", progress);
    const [path, body, options, callback] = mocks.requestUpload.mock.calls[0];
    expect(path).toBe("/library/files");
    expect(body.get("file")).toBe(file);
    expect(body.get("parent_id")).toBe("folder");
    expect(options).toEqual({});
    expect(callback).toBe(progress);
  });

  it("downloads through the authenticated blob wrapper and propagates cancellation", () => {
    const controller = new AbortController();
    const progress = vi.fn();
    void libraryApi.file("file/id", "attachment", controller.signal, progress);
    expect(mocks.requestBlob).toHaveBeenCalledWith(
      "/library/items/file%2Fid/file?disposition=attachment",
      { signal: controller.signal },
      progress,
    );
  });
});
