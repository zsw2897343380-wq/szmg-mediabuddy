import { useAsyncData } from "@/hooks/useAsyncData";
import { hotspotApi } from "../api/hotspot.api";
import { HOTSPOT_TREND_RANGE } from "../model/constants";
import type { HotspotDetail, TrendPoint } from "../model/types";

export interface HotspotDetailData {
  detail: HotspotDetail;
  trends: TrendPoint[];
}

export function useHotspotDetail(eventId: string | undefined) {
  return useAsyncData<HotspotDetailData | null>(
    async () => {
      if (!eventId) return null;
      const [detailResult, trendResult] = await Promise.all([
        hotspotApi.detail(eventId),
        hotspotApi.trends(eventId, HOTSPOT_TREND_RANGE).catch(() => null),
      ]);
      return { detail: detailResult.data, trends: trendResult?.data ?? [] };
    },
    `hotspot:detail:${eventId ?? ""}`,
    { enabled: Boolean(eventId) },
  );
}
