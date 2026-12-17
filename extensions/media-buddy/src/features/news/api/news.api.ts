import { apiGet, apiPost } from "@/services/http";
import type { ApiResponse, QueryParams } from "@/shared/types/api";
import type {
  NewsConvertPayload,
  NewsItem,
  NewsListResponse,
  NewsSourcesData,
} from "../model/types";

export const newsApi = {
  list(params: QueryParams): Promise<NewsListResponse> {
    return apiGet<NewsListResponse>("/admin/ns/news/list", params);
  },

  sources(): Promise<ApiResponse<NewsSourcesData>> {
    return apiGet<ApiResponse<NewsSourcesData>>("/admin/ns/news/sources");
  },

  detail(newsId: string): Promise<ApiResponse<NewsItem>> {
    return apiGet<ApiResponse<NewsItem>>(
      `/admin/ns/news/${encodeURIComponent(newsId)}`,
    );
  },

  ignore(newsId: string): Promise<ApiResponse<null>> {
    return apiPost<ApiResponse<null>>(
      `/admin/ns/news/ignore/${encodeURIComponent(newsId)}`,
    );
  },

  convert(
    newsId: string,
    payload: NewsConvertPayload | null,
  ): Promise<ApiResponse<string>> {
    return apiPost<ApiResponse<string>>(
      `/admin/ns/news/convert/${encodeURIComponent(newsId)}`,
      payload,
    );
  },
};
