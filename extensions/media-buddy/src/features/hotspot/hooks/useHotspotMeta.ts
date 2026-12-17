import { useAsyncData } from "@/hooks/useAsyncData";
import { hotspotApi } from "../api/hotspot.api";

/** 行业 / 垂域筛选项；非关键数据，失败时页面保持可用。 */
export function useHotspotCategories() {
  return useAsyncData(
    () => hotspotApi.categories().then((result) => result.data),
    "hotspot:categories",
  );
}

/** 今日脉搏；非关键数据，支持手动刷新。 */
export function useHotspotTicker(limit = 10) {
  return useAsyncData(
    () => hotspotApi.ticker(limit).then((result) => result.data),
    `hotspot:ticker:${limit}`,
  );
}
