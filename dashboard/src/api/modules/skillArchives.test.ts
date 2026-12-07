import { expect, it, vi } from "vitest";
import { uploadSkillArchive } from "./skillArchives";
import { requestUpload } from "../request";

vi.mock("../request", () => ({ requestUpload: vi.fn() }));

it("sends the original archive as multipart with import options", async () => {
  const result = { imported: 2, skipped: 1, failed: 0 };
  vi.mocked(requestUpload).mockResolvedValue(result);
  const file = new File([new Uint8Array([80, 75, 0, 255])], "original.zip", {
    type: "application/zip",
  });
  expect(
    await uploadSkillArchive("/shared-skills/import-zip", file, {
      overwrite: false,
      published: true,
      category: "写作",
    }),
  ).toEqual(result);
  const [path, form] = vi.mocked(requestUpload).mock.calls[0];
  expect(path).toBe("/shared-skills/import-zip");
  expect(form.get("file")).toBe(file);
  expect(form.get("overwrite")).toBe("false");
  expect(form.get("published")).toBe("true");
  expect(form.get("category")).toBe("写作");
  expect([...form.keys()]).toEqual([
    "file",
    "overwrite",
    "published",
    "category",
  ]);
});
