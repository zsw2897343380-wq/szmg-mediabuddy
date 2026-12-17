import type { ProgressStatus } from "./types";

export const STUDIO_API_ROOT = "/admin/ns/mateHuman-gen";
export const STUDIO_LIBRARY_PAGE_SIZE = 10;
export const STUDIO_RECORD_PAGE_SIZE = 10;
export const STUDIO_POLL_INTERVAL = 2000;
export const STUDIO_POLL_MAX_ATTEMPTS = 300;
export const STUDIO_STREAM_TIMEOUT = 610_000;

export const PROGRESS_LABELS: Record<ProgressStatus, string> = {
  COMMIT: "已提交",
  MAKING: "制作中",
  SUCCESS: "已完成",
  FAIL: "生成失败",
};

export const RECORD_STATUS_OPTIONS = [
  { value: "0", label: "进行中" },
  { value: "1", label: "已完成" },
  { value: "2", label: "已失败" },
] as const;

export const RECORD_STATUS_LABELS: Record<string, string> = Object.fromEntries(
  RECORD_STATUS_OPTIONS.map((option) => [option.value, option.label]),
);

/** 需要按整数 ID 校验的字段，避免长 ID 被当作数字四舍五入。 */
export const INTEGER_FIELD_KEYS = new Set([
  "scriptId",
  "topicId",
  "prodTaskId",
  "directoryId",
  "libraryId",
  "userId",
  "operatorId",
]);
