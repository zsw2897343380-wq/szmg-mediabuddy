import type { BadgeTone } from "@/components/ui/Badge";
import type {
  ReviewComment,
  ReviewDetail,
  ReviewNode,
  ReviewPageData,
  ReviewTaskRow,
} from "./types";

const PASS_STATUSES = ["pass", "approved", "completed", "done"];
const REJECT_STATUSES = ["reject", "rejected", "back", "terminated"];
const WAITING_STATUSES = ["waiting", "pending", "todo"];
const RUNNING_STATUSES = ["running", "processing"];

/**
 * 审核列表接口在不同标签下返回层级不完全一致，
 * 这里逐层向下查找带 rows 的对象，兼容 R<Page> 与 R<R<Page>> 两种包装。
 */
export function unwrapReviewPage(payload: unknown): ReviewPageData {
  let current: unknown = payload;
  for (let depth = 0; depth < 6; depth += 1) {
    if (!current || typeof current !== "object") break;
    const record = current as Record<string, unknown>;
    if (Array.isArray(record.rows)) {
      return {
        total: Number(record.total ?? record.rows.length) || 0,
        rows: record.rows as ReviewTaskRow[],
      };
    }
    current = record.data;
  }
  return { total: 0, rows: [] };
}

export function getFlowTone(status: string | undefined): BadgeTone {
  if (!status) return "neutral";
  const value = status.toLowerCase();
  if (PASS_STATUSES.includes(value)) return "green";
  if (REJECT_STATUSES.includes(value)) return "red";
  if (WAITING_STATUSES.includes(value)) return "amber";
  if (RUNNING_STATUSES.includes(value)) return "blue";
  return "neutral";
}

export function getFlowLabel(node: ReviewNode): string {
  const status = node.flowStatus?.toLowerCase() ?? "";
  if (PASS_STATUSES.includes(status)) return "已通过";
  if (REJECT_STATUSES.includes(status)) return "已驳回";
  if (WAITING_STATUSES.includes(status)) return "待处理";
  return node.flowStatus || node.flowStatusName || "未知";
}

/** 列表徽标展示用的中文流程状态 */
export function getFlowDisplayStatus(status: string | undefined): string {
  if (!status) return "未发起";
  const value = status.toLowerCase();
  if (value === "waiting") return "待审核";
  if (PASS_STATUSES.includes(value)) return "已通过";
  if (REJECT_STATUSES.includes(value)) return "已驳回";
  if (WAITING_STATUSES.includes(value)) return "待处理";
  if (RUNNING_STATUSES.includes(value)) return "处理中";
  return status;
}

export function getCommentTypeLabel(type: string | undefined): string {
  if (type === "1") return "建议";
  if (type === "2") return "提示";
  if (type === "3") return "修改";
  return type || "评论";
}

export function formatTimepoint(seconds: number | undefined): string {
  if (seconds === undefined || seconds === null) return "00:00";
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

export function getCurrentReviewNode(
  detail: ReviewDetail | null,
): ReviewNode | null {
  if (!detail) return null;
  if (detail.nodeStatusVo) return detail.nodeStatusVo;
  const history = detail.flowHisTaskVos ?? [];
  return (
    history.find((node) =>
      WAITING_STATUSES.includes(node.flowStatus?.toLowerCase() ?? ""),
    ) ?? null
  );
}

export function sortCommentsByTime(comments: ReviewComment[]): ReviewComment[] {
  return [...comments].sort((a, b) => (a.timePoint ?? 0) - (b.timePoint ?? 0));
}

export function countRowsByFlowStatus(
  rows: ReviewTaskRow[],
  status: string,
): number {
  return rows.filter(
    (row) => row.nodeStatusVo?.flowStatus?.toLowerCase() === status,
  ).length;
}
