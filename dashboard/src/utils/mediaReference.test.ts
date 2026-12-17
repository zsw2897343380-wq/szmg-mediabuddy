import { it, expect } from "vitest";
import { withReference, readReference } from "./mediaReference";

it.each([false, true])(
  "round-trips a historical reference (web=%s)",
  (allowWeb) => {
    const snapshot = {
      kind: "news" as const,
      title: "标题",
      fields: { 正文: "第一行\n第二行 <b>文字</b>", 评分: "0" },
    };
    const prompt = "提炼要点";
    expect(readReference(withReference(prompt, snapshot, allowWeb))).toEqual({
      prompt,
      snapshots: [snapshot],
      allowWeb,
    });
  },
);
it("leaves plain and malformed messages alone", () => {
  expect(readReference("普通消息")).toBeNull();
  expect(
    readReference("测试\n\n【MediaBuddy 引用快照 v1】\nabc\n{}"),
  ).toBeNull();
});

it("round trips mixed references and preserves source IDs on edits", () => {
  const items = [
    {
      kind: "news" as const,
      sourceId: "id",
      title: "one",
      fields: { body: "first" },
    },
    {
      kind: "hotspot" as const,
      sourceId: "id",
      title: "two",
      fields: { body: "second" },
    },
  ];
  const result = readReference(withReference("compare", items, false));
  expect(result).toEqual({
    prompt: "compare",
    snapshots: items,
    allowWeb: false,
  });
  expect(
    readReference(withReference("edit", result!.snapshots, true))?.snapshots,
  ).toEqual(items);
  expect(readReference(withReference("empty", [], false))).toBeNull();
  expect(
    readReference(
      withReference("invalid", items, false).replace('"second"', "null"),
    ),
  ).toBeNull();
});
