import type { BadgeTone } from "@/components/ui/Badge";
import type { QueryParams } from "@/shared/types/api";
import { parseJsonArray } from "@/shared/utils/json";
import {
  CHINA_UTC_OFFSET_HOURS,
  createInitialNewsFilters,
  getTodayDateValue,
} from "./constants";
import type { NewsFilters, NewsItem } from "./types";

export function getNewsStatus(status: number | undefined): {
  label: string;
  tone: BadgeTone;
} {
  if (status === 1) return { label: "已转选题", tone: "green" };
  if (status === 2) return { label: "已忽略", tone: "red" };
  return { label: "待用", tone: "neutral" };
}

export function getCredibilityMeta(level: string | undefined): {
  label: string;
  tone: BadgeTone;
} {
  if (level === "high") return { label: "高可信", tone: "green" };
  if (level === "medium") return { label: "中可信", tone: "amber" };
  if (level === "low") return { label: "低可信", tone: "red" };
  return { label: "未评级", tone: "neutral" };
}

export function getNewsTags(item: NewsItem): string[] {
  return item.aiTagList ?? parseJsonArray<string>(item.aiTag, []);
}

export function hasActiveNewsFilters(filters: NewsFilters): boolean {
  const initial = createInitialNewsFilters();
  return (
    filters.keyword !== initial.keyword ||
    filters.status !== initial.status ||
    filters.credibilityLevel !== initial.credibilityLevel ||
    filters.hasDoubt !== initial.hasDoubt ||
    filters.sourceName !== initial.sourceName ||
    filters.category !== initial.category ||
    filters.aiScoreMin !== initial.aiScoreMin ||
    filters.publishDate !== getTodayDateValue() ||
    filters.orderBy !== initial.orderBy ||
    filters.orderDirection !== initial.orderDirection
  );
}

// 资讯接口接收毫秒时间戳，日期筛选覆盖北京时间当天的首尾毫秒。
export function buildNewsDayRange(dateValue: string) {
  const [year, month, day] = dateValue.split("-").map(Number);
  const startTime = Date.UTC(year, month - 1, day, -CHINA_UTC_OFFSET_HOURS);
  return { startTime, endTime: startTime + 24 * 60 * 60 * 1000 - 1 };
}

export function buildNewsListParams(
  filters: NewsFilters,
  pageSize: number,
): QueryParams {
  const params: QueryParams = {
    pageNum: filters.pageNum,
    pageSize,
    keyword: filters.keyword,
    status: filters.status,
    credibilityLevel: filters.credibilityLevel,
    hasDoubt:
      filters.hasDoubt === ""
        ? ""
        : filters.hasDoubt === "true"
          ? "true"
          : "false",
    sourceName: filters.sourceName,
    category: filters.category,
    aiScoreMin: filters.aiScoreMin,
    orderBy: filters.orderBy,
    orderDirection: filters.orderDirection,
  };

  // 默认查询北京时间当天发布的资讯；空日期表示全部日期。
  if (filters.publishDate) {
    const { startTime, endTime } = buildNewsDayRange(filters.publishDate);
    params.startTime = startTime;
    params.endTime = endTime;
  }

  return params;
}
