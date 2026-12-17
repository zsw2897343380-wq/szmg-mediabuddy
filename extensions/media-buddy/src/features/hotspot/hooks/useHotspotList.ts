import { useAsyncData } from "@/hooks/useAsyncData";
import { hotspotApi } from "../api/hotspot.api";
import { buildHotspotListParams } from "../model/hotspot.utils";
import type {
  HotspotFilters,
  HotspotMode,
  HotspotPageData,
} from "../model/types";

export function useHotspotList(
  mode: HotspotMode,
  filters: HotspotFilters,
  pageSize: number,
) {
  const params = buildHotspotListParams(mode, filters, pageSize);
  const emptyPage: HotspotPageData = { total: 0, list: [] };

  return useAsyncData(
    async () => {
      const response =
        mode === "search"
          ? await hotspotApi.search(params)
          : await hotspotApi.forecast(params);
      return response.data ?? emptyPage;
    },
    `${mode}:${JSON.stringify(params)}`,
  );
}
