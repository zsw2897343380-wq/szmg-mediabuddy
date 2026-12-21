import { afterEach, expect, it, vi } from "vitest";
import { requestUpload } from "./request";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("accepts an empty 204 after posting project attachments", async () => {
  class Upload {
    status = 204;
    responseText = "";
    onload = () => {};
    open() {}
    setRequestHeader() {}
    getResponseHeader() {
      return null;
    }
    send() {
      this.onload();
    }
  }
  vi.stubGlobal("BASE_URL", "");
  vi.stubGlobal("XMLHttpRequest", Upload);
  await expect(
    requestUpload<void>("/projects/p/discussions/project/p", new FormData()),
  ).resolves.toBeUndefined();
});
