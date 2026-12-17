import { useAsyncData } from "@/hooks/useAsyncData";
import { newsApi } from "../api/news.api";

export function useNewsSources() {
  return useAsyncData(
    () => newsApi.sources().then((result) => result.data),
    "news:sources",
  );
}
