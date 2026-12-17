import { expect, it } from "vitest";
import { newsReference } from "./reference";

it("keeps the full article, source and zero scores without internal metadata", () => {
  const contentText = "报道内容".repeat(1500);
  const data = newsReference({
    id: "1",
    title: "  新闻 ",
    contentText,
    canonicalSourceName: "来源一",
    sourceUrl: "https://example.com",
    totalScore: 0,
    doubtCount: 0,
    rawId: "private",
    aiTagList: ["科技"],
  });
  expect(data.title).toBe("新闻");
  expect(data.fields).toMatchObject({
    正文: contentText,
    来源: "来源一",
    原文链接: "https://example.com",
    综合评分: "0",
    疑点数量: "0",
    标签: '["科技"]',
  });
  expect(JSON.stringify(data)).not.toContain("private");
});
it("reports missing article text without substituting a URL", () => {
  expect(newsReference({ id: "1", contentText: " " }).fields.正文).toContain(
    "未提供正文",
  );
});
