import type { HotspotFilters } from "./types";

// 让每个完整分页在 2、3、4 列布局下均能填满末行。
export const HOTSPOT_PAGE_SIZE = 12;

export const INITIAL_HOTSPOT_FILTERS: HotspotFilters = {
  keyword: "",
  industry: "",
  subCategory: "",
  verticalCate: "",
  prov: "",
  city: "",
  forecastType: "",
  timeWindow: "",
  sortType: "",
  pageNum: 1,
};

export const HOTSPOT_TREND_RANGE = "近7天";
