import { useAsyncData } from "@/hooks/useAsyncData";
import { newsApi } from "../api/news.api";

export function useNewsDetail(newsId: string | undefined) {
  return useAsyncData(
    () =>
      newsId
        ? newsApi.detail(newsId).then((result) => result.data)
        : Promise.resolve(null),
    `news:detail:${newsId ?? ""}`,
    { enabled: Boolean(newsId) },
  );
}
