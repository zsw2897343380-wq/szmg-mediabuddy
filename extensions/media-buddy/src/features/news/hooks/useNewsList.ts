import { useAsyncData } from "@/hooks/useAsyncData";
import { newsApi } from "../api/news.api";
import { buildNewsListParams } from "../model/news.utils";
import type { NewsFilters } from "../model/types";

export function useNewsList(filters: NewsFilters, pageSize: number) {
  const params = buildNewsListParams(filters, pageSize);
  return useAsyncData(() => newsApi.list(params), JSON.stringify(params));
}
