import { useAsyncData } from "@/hooks/useAsyncData";
import { reviewApi } from "../api/review.api";
import { sortCommentsByTime, unwrapReviewPage } from "../model/review.utils";
import type { ReviewComment, ReviewDetail, ReviewTab } from "../model/types";

export function useReviewList(
  activeTab: ReviewTab,
  pageNum: number,
  pageSize: number,
) {
  return useAsyncData(
    async () =>
      unwrapReviewPage(await reviewApi.list(activeTab, pageNum, pageSize)),
    `review:list:${activeTab}:${pageNum}:${pageSize}`,
  );
}

export function useReviewDetail(fileId: string | undefined) {
  return useAsyncData<ReviewDetail | null>(
    () =>
      fileId
        ? reviewApi.detail(fileId).then((result) => result.data)
        : Promise.resolve(null),
    `review:detail:${fileId ?? ""}`,
    { enabled: Boolean(fileId) },
  );
}

export function useReviewComments(fileId: string | undefined) {
  return useAsyncData<ReviewComment[]>(
    () =>
      fileId
        ? reviewApi
            .comments(fileId)
            .then((result) => sortCommentsByTime(result.data ?? []))
        : Promise.resolve([]),
    `review:comments:${fileId ?? ""}`,
    { enabled: Boolean(fileId), initialData: [] },
  );
}
