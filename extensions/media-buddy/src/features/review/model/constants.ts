import type { ReviewCommentForm, ReviewTab } from "./types";

export const REVIEW_PAGE_SIZE = 10;

/** “每页”统计卡点击时循环切换的每页条数 */
export const REVIEW_PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

export const REVIEW_TABS: ReadonlyArray<{
  key: ReviewTab;
  label: string;
  hint: string;
}> = [
  { key: "taskList", label: "我的待办", hint: "分配给我的待审" },
  { key: "taskList/all", label: "全部待办", hint: "租户内全部待审" },
  { key: "getReviewFinish", label: "我的已办", hint: "我已处理的审核" },
  { key: "getReviewCurrent", label: "我发起的", hint: "由我发起的流程" },
  { key: "getAllReviewTasks", label: "全部任务", hint: "待办与已办合集" },
];

export const INITIAL_START_FORM = {
  fileId: "",
  fileName: "",
};

export const INITIAL_COMMENT_FORM: ReviewCommentForm = {
  timePoint: "",
  content: "",
  commentType: "1",
};
