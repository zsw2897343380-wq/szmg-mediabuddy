import { describe, expect, it } from "vitest";
import {
  findDirectoryName,
  getMediaSourceLabel,
  getMediaTypeLabel,
  matchesMediaSelection,
  parseMediaTags,
} from "./media.utils";
import type { FileDirectoryNode, MediaFileItem } from "./types";

const file: MediaFileItem = {
  id: "1",
  itemType: "file",
  scope: "PERSONAL",
  type: "video",
  sourceType: "scene",
};

describe("media model utils", () => {
  it("parses tag input with mixed separators", () => {
    expect(parseMediaTags("人物, 街景，夜景; 人物\n城市")).toEqual([
      "人物",
      "街景",
      "夜景",
      "城市",
    ]);
    expect(parseMediaTags("  ")).toEqual([]);
  });

  it("maps media type and source labels", () => {
    expect(getMediaTypeLabel("text")).toBe("稿件");
    expect(getMediaTypeLabel("srt")).toBe("字幕");
    expect(getMediaTypeLabel("unknown")).toBe("素材");
    expect(getMediaSourceLabel("scene")).toBe("镜头");
    expect(getMediaSourceLabel("interview")).toBe("采访");
    expect(getMediaSourceLabel(undefined)).toBe("素材");
  });

  it("filters by scope, type and source type", () => {
    expect(matchesMediaSelection(file, "PERSONAL", "video", ["scene"])).toBe(
      true,
    );
    expect(matchesMediaSelection(file, "PUBLIC", "video", ["scene"])).toBe(
      false,
    );
    expect(
      matchesMediaSelection(file, "PERSONAL", "video", ["interview"]),
    ).toBe(false);
    expect(matchesMediaSelection(file, "PERSONAL", "audio")).toBe(false);
    expect(
      matchesMediaSelection(
        { ...file, itemType: "folder" },
        "PERSONAL",
        "video",
      ),
    ).toBe(false);
  });

  it("finds nested directory names", () => {
    const tree: FileDirectoryNode[] = [
      {
        id: "1",
        name: "一级",
        children: [
          { id: "2", name: "二级", children: [{ id: "3", name: "三级" }] },
        ],
      },
    ];
    expect(findDirectoryName(tree, "3")).toBe("三级");
    expect(findDirectoryName(tree, "1")).toBe("一级");
    expect(findDirectoryName(tree, "404")).toBeNull();
  });
});
