import type { PageResult } from "@/shared/types/api";
import type {
  AudioInput,
  Human,
  ProgressStatus,
  TaskInput,
  VideoInput,
  Voice,
} from "./types";

export function fields(form: HTMLFormElement) {
  return Object.fromEntries(
    Array.from(new FormData(form), ([key, value]) => [
      key,
      String(value).trim(),
    ]),
  );
}

export function isPendingStatus(status: ProgressStatus | undefined): boolean {
  return status === "COMMIT" || status === "MAKING";
}

export function mergeVoices(...groups: Array<Voice[] | undefined>): Voice[] {
  const rows = groups.flatMap((group) => group ?? []);
  return Array.from(new Map(rows.map((voice) => [voice.id, voice])).values());
}

/**
 * 统一分页结果：
 * - 后端已按 pageNum / pageSize 分页时直接使用返回行；
 * - 若个别接口暂时忽略分页参数返回了全量列表，则在前端按页截取，保证分页展示正确。
 */
export function normalizePagedResult<T>(
  page: PageResult<T>,
  pageNum: number,
  pageSize: number,
): PageResult<T> {
  const rows = Array.isArray(page.rows) ? page.rows : [];
  const rawTotal = Number(page.total);
  const total = Number.isFinite(rawTotal)
    ? Math.max(rawTotal, rows.length)
    : rows.length;
  if (rows.length > pageSize) {
    const start = (pageNum - 1) * pageSize;
    return { ...page, rows: rows.slice(start, start + pageSize), total };
  }
  return { ...page, rows, total };
}

export function taskInput(
  fields: Record<string, string>,
  voice: Voice,
  human?: Human,
): TaskInput {
  const audio: AudioInput = {
    name: fields.name.trim(),
    script: fields.script.trim(),
    speed: Number(fields.speed),
    timbreKey: voice.timbreNo,
    timbreName: voice.name,
  };
  if (!audio.name || !audio.script || !audio.timbreKey || !(audio.speed > 0)) {
    throw new Error("请填写任务名称、文稿，并检查音色和语速");
  }
  for (const key of ["scriptId", "topicId", "prodTaskId"] as const) {
    if (fields[key]) audio[key] = fields[key];
  }
  if (!human) return audio;
  if (!human.id || !human.digitalHumanNo || !human.name) {
    throw new Error("数字人资料不完整，请重新选择");
  }
  const video: VideoInput = {
    ...audio,
    digitalHumanId: human.id,
    videoHumanId: human.digitalHumanNo,
    digitalHumanName: human.name,
    mode: human.type,
  };
  for (const key of [
    "digitalHumanNickname",
    "sceneUrl",
    "sceneId",
    "sceneType",
    "sceneMap",
    "resolution",
    "sceneMode",
  ]) {
    if (fields[key]) Object.assign(video, { [key]: fields[key] });
  }
  if (fields.frameRate) video.frameRate = Number(fields.frameRate);
  return video;
}
