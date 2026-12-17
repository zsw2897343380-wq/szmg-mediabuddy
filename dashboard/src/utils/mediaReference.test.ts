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
      snapshot,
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
