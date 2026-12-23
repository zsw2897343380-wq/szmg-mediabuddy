import { describe, expect, it } from "vitest";
import { createInitialNewsFilters, getTodayDateValue } from "./constants";
import {
  buildNewsDayRange,
  buildNewsListParams,
  getCredibilityMeta,
  getNewsStatus,
  getNewsTags,
  hasActiveNewsFilters,
} from "./news.utils";
import type { NewsItem } from "./types";

const baseItem: NewsItem = { id: "n1" };

describe("news model utils", () => {
  it("maps news status and credibility into badge meta", () => {
    expect(getNewsStatus(0)).toEqual({ label: "待用", tone: "neutral" });
    expect(getNewsStatus(1)).toEqual({ label: "已转选题", tone: "green" });
    expect(getNewsStatus(2)).toEqual({ label: "已忽略", tone: "red" });

    expect(getCredibilityMeta("high")).toEqual({
      label: "高可信",
      tone: "green",
    });
    expect(getCredibilityMeta("medium")).toEqual({
      label: "中可信",
      tone: "amber",
    });
    expect(getCredibilityMeta("low")).toEqual({ label: "低可信", tone: "red" });
    expect(getCredibilityMeta(undefined)).toEqual({
      label: "未评级",
      tone: "neutral",
    });
  });

  it("prefers aiTagList and falls back to tolerant JSON parsing", () => {
    expect(
      getNewsTags({ ...baseItem, aiTagList: ["AI"], aiTag: '["旧标签"]' }),
    ).toEqual(["AI"]);
    expect(getNewsTags({ ...baseItem, aiTag: '["AI","文博会"]' })).toEqual([
      "AI",
      "文博会",
    ]);
    expect(getNewsTags({ ...baseItem, aiTag: "broken-json" })).toEqual([]);
    expect(getNewsTags(baseItem)).toEqual([]);
  });

  it("defaults to today's Beijing date", () => {
    const initial = createInitialNewsFilters();
    expect(initial.publishDate).toBe(getTodayDateValue());
    // UTC 2026-01-02 16:30 = 北京时间 2026-01-03 00:30
    expect(getTodayDateValue(new Date("2026-01-02T16:30:00Z"))).toBe(
      "2026-01-03",
    );
    expect(getTodayDateValue(new Date("2026-01-02T15:59:59Z"))).toBe(
      "2026-01-02",
    );
  });

  it("converts a Beijing day to the UTC range expected by the gateway", () => {
    expect(buildNewsDayRange("2026-12-15")).toEqual({
      startTime: Date.parse("2026-12-15T00:00:00.000+08:00"),
      endTime: Date.parse("2026-12-15T23:59:59.999+08:00"),
    });
    expect(buildNewsDayRange("2026-12-14")).toEqual({
      startTime: Date.parse("2026-12-14T00:00:00.000+08:00"),
      endTime: Date.parse("2026-12-14T23:59:59.999+08:00"),
    });
  });

  it("builds list params with today's startTime / endTime and normalizes hasDoubt", () => {
    const params = buildNewsListParams(
      {
        ...createInitialNewsFilters(),
        keyword: "AI",
        hasDoubt: "true",
        sourceName: "sztv",
        publishDate: "2026-12-14",
        pageNum: 3,
      },
      12,
    );

    expect(params).toMatchObject({
      pageNum: 3,
      pageSize: 12,
      keyword: "AI",
      hasDoubt: "true",
      sourceName: "sztv",
      startTime: Date.parse("2026-12-14T00:00:00.000+08:00"),
      endTime: Date.parse("2026-12-14T23:59:59.999+08:00"),
      orderBy: "aiScore",
      orderDirection: "desc",
    });

    expect(
      buildNewsListParams(
        { ...createInitialNewsFilters(), hasDoubt: "false" },
        12,
      ).hasDoubt,
    ).toBe("false");
    expect(
      buildNewsListParams({ ...createInitialNewsFilters(), hasDoubt: "" }, 12)
        .hasDoubt,
    ).toBe("");

    const allDates = buildNewsListParams(
      { ...createInitialNewsFilters(), publishDate: "" },
      12,
    );
    expect(allDates.startTime).toBeUndefined();
    expect(allDates.endTime).toBeUndefined();
  });

  it("detects active filters across all filter fields including date", () => {
    expect(hasActiveNewsFilters(createInitialNewsFilters())).toBe(false);
    expect(
      hasActiveNewsFilters({ ...createInitialNewsFilters(), pageNum: 3 }),
    ).toBe(false);
    expect(
      hasActiveNewsFilters({ ...createInitialNewsFilters(), keyword: "AI" }),
    ).toBe(true);
    expect(
      hasActiveNewsFilters({ ...createInitialNewsFilters(), status: "0" }),
    ).toBe(true);
    expect(
      hasActiveNewsFilters({
        ...createInitialNewsFilters(),
        credibilityLevel: "high",
      }),
    ).toBe(true);
    expect(
      hasActiveNewsFilters({ ...createInitialNewsFilters(), hasDoubt: "true" }),
    ).toBe(true);
    expect(
      hasActiveNewsFilters({ ...createInitialNewsFilters(), category: "tech" }),
    ).toBe(true);
    expect(
      hasActiveNewsFilters({
        ...createInitialNewsFilters(),
        sourceName: "sztv",
      }),
    ).toBe(true);
    expect(
      hasActiveNewsFilters({
        ...createInitialNewsFilters(),
        publishDate: "2026-12-14",
      }),
    ).toBe(true);
    expect(
      hasActiveNewsFilters({ ...createInitialNewsFilters(), publishDate: "" }),
    ).toBe(true);
    expect(
      hasActiveNewsFilters({
        ...createInitialNewsFilters(),
        orderBy: "publishTime",
      }),
    ).toBe(true);
    expect(
      hasActiveNewsFilters({
        ...createInitialNewsFilters(),
        orderDirection: "asc",
      }),
    ).toBe(true);
  });
});
