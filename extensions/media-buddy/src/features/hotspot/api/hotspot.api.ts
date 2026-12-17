import { apiGet } from "@/services/http";
import type { ApiResponse, QueryParams } from "@/shared/types/api";
import type {
  HotspotCategories,
  HotspotDetail,
  HotspotPageData,
  TickerData,
  TrendPoint,
} from "../model/types";

export const hotspotApi = {
  categories(): Promise<ApiResponse<HotspotCategories>> {
    return apiGet<ApiResponse<HotspotCategories>>(
      "/app/hotspot-assistant/categories",
    );
  },

  ticker(limit = 10): Promise<ApiResponse<TickerData>> {
    return apiGet<ApiResponse<TickerData>>("/app/hotspot-assistant/ticker", {
      limit,
    });
  },

  search(params: QueryParams): Promise<ApiResponse<HotspotPageData>> {
    return apiGet<ApiResponse<HotspotPageData>>(
      "/app/hotspot-assistant/search",
      params,
    );
  },

  forecast(params: QueryParams): Promise<ApiResponse<HotspotPageData>> {
    return apiGet<ApiResponse<HotspotPageData>>(
      "/app/hotspot-assistant/forecast",
      params,
    );
  },

  detail(eventId: string): Promise<ApiResponse<HotspotDetail>> {
    return apiGet<ApiResponse<HotspotDetail>>(
      `/app/hotspot-assistant/events/${encodeURIComponent(eventId)}`,
    );
  },

  trends(eventId: string, range: string): Promise<ApiResponse<TrendPoint[]>> {
    return apiGet<ApiResponse<TrendPoint[]>>(
      `/app/hotspot-assistant/events/${encodeURIComponent(eventId)}/trends`,
      { range },
    );
  },
};
