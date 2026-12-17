export type ReviewTab =
  | "taskList"
  | "taskList/all"
  | "getReviewFinish"
  | "getReviewCurrent"
  | "getAllReviewTasks";

export type ReviewDecisionAction = "pass" | "back";

export interface ReviewFile {
  id: string;
  fileId?: string;
  name?: string;
  fileIdUrl?: string;
  previewFileIdUrl?: string;
  thumbnailIdUrl?: string | null;
  sourceType?: string;
  type?: string;
  fileSize?: number;
  createTime?: string;
  updateTime?: string;
}

export interface ReviewNode {
  id?: string;
  flowStatusName?: string | null;
  nodeCode?: string;
  nodeName?: string;
  nodeType?: number;
  instanceId?: string;
  taskId?: string;
  flowStatus?: string;
  message?: string | null;
  approver?: string | null;
  approveName?: string | null;
  createTime?: string | null;
  updateTime?: string | null;
  isCurrentNode?: boolean;
}

export interface ReviewComment {
  id?: string;
  fileId?: string;
  timePoint?: number;
  content?: string;
  commentType?: string;
  createTime?: string;
  createByName?: string;
  createBy?: string;
  [key: string]: unknown;
}

export interface ReviewTaskRow {
  fileResourceVo?: ReviewFile;
  nodeStatusVo?: ReviewNode | null;
  flowHisTaskVos?: ReviewNode[] | null;
  commentVos?: ReviewComment[] | null;
}

export interface ReviewDetail {
  fileResourceVo?: ReviewFile;
  nodeStatusVo?: ReviewNode | null;
  flowHisTaskVos?: ReviewNode[] | null;
  commentVos?: ReviewComment[] | null;
}

export interface ReviewPageData {
  total: number;
  rows: ReviewTaskRow[];
}

export interface StartWorkflowForm {
  fileId: string;
  fileName: string;
}

export interface ReviewCommentForm {
  timePoint: string;
  content: string;
  commentType: string;
}

export interface ReviewDecisionPayload {
  taskId?: string;
  message: string;
  fileId: string;
  nodeCode?: string;
}

export interface ReviewCommentPayload {
  fileId: string;
  timePoint: number;
  content: string;
  commentType: string;
}
