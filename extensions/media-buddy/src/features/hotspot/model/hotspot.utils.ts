import type { BadgeTone } from "@/components/ui/Badge";
import type { QueryParams } from "@/shared/types/api";
import type { HotspotFilters, HotspotMode } from "./types";

export function getHotspotLevelTone(level: string | undefined): BadgeTone {
  if (level === "S+" || level === "S") return "red";
  if (level === "A") return "amber";
  if (level === "B") return "blue";
  return "neutral";
}

export function buildHotspotListParams(
  mode: HotspotMode,
  filters: HotspotFilters,
  pageSize: number,
): QueryParams {
  return {
    pageNum: filters.pageNum,
    pageSize,
    keyword: mode === "search" ? filters.keyword : "",
    industry: filters.industry,
    subCategory: filters.subCategory,
    verticalCate: filters.verticalCate,
    prov: filters.prov,
    city: filters.city,
    forecastType: mode === "forecast" ? filters.forecastType : "",
    timeWindow: mode === "forecast" ? filters.timeWindow : "",
    sortType: filters.sortType,
  };
}
