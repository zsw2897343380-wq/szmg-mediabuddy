import type { NewsFilters } from "./types";

export const NEWS_PAGE_SIZE = 12;

/** 网关数据按北京时间展示，日期筛选也固定使用 UTC+8 的“今天”。 */
export const CHINA_UTC_OFFSET_HOURS = 8;
const CHINA_OFFSET_MS = CHINA_UTC_OFFSET_HOURS * 60 * 60 * 1000;

export function getTodayDateValue(date = new Date()): string {
  return new Date(date.getTime() + CHINA_OFFSET_MS).toISOString().slice(0, 10);
}

/** 每次创建新的筛选状态，避免应用跨天运行后仍使用旧的“今天”。 */
export function createInitialNewsFilters(): NewsFilters {
  return {
    keyword: "",
    status: "",
    credibilityLevel: "",
    hasDoubt: "",
    sourceName: "",
    category: "",
    aiScoreMin: "",
    publishDate: getTodayDateValue(),
    orderBy: "aiScore",
    orderDirection: "desc",
    pageNum: 1,
  };
}

export const NEWS_SCORE_LABELS: Record<string, string> = {
  timeliness: "时效性",
  importance: "重要性",
  prominence: "显著性",
  proximity: "贴近性",
  unusualness: "新奇性",
};
