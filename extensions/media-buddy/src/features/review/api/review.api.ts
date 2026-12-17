import { apiGet, apiPost } from "@/services/http";
import type { ApiResponse } from "@/shared/types/api";
import type {
  ReviewComment,
  ReviewCommentPayload,
  ReviewDecisionPayload,
  ReviewDetail,
  ReviewTab,
  StartWorkflowForm,
} from "../model/types";

export const reviewApi = {
  list(
    tab: ReviewTab,
    pageNum: number,
    pageSize: number,
  ): Promise<ApiResponse<unknown>> {
    return apiGet<ApiResponse<unknown>>(`/admin/video/review/${tab}`, {
      pageNum,
      pageSize,
    });
  },

  detail(fileId: string): Promise<ApiResponse<ReviewDetail>> {
    // 外部接口字段名固定为 filetId，需保持原样。
    return apiGet<ApiResponse<ReviewDetail>>(
      "/admin/video/review/getVideoReviewInfo",
      {
        filetId: fileId,
      },
    );
  },

  comments(fileId: string): Promise<ApiResponse<ReviewComment[]>> {
    return apiGet<ApiResponse<ReviewComment[]>>(
      "/admin/video/review/comment/list",
      { fileId },
    );
  },

  pass(payload: ReviewDecisionPayload): Promise<ApiResponse<unknown>> {
    return apiPost<ApiResponse<unknown>>(
      "/admin/video/review/passReviewNode",
      payload,
    );
  },

  back(payload: ReviewDecisionPayload): Promise<ApiResponse<unknown>> {
    return apiPost<ApiResponse<unknown>>(
      "/admin/video/review/backReviewNode",
      payload,
    );
  },

  addComment(payload: ReviewCommentPayload): Promise<ApiResponse<unknown>> {
    return apiPost<ApiResponse<unknown>>(
      "/admin/video/review/comment",
      payload,
    );
  },

  startWorkflow(params: StartWorkflowForm): Promise<ApiResponse<unknown>> {
    return apiGet<ApiResponse<unknown>>("/admin/video/review/startWorkFlow", {
      fileId: params.fileId,
      fileName: params.fileName,
    });
  },
};
