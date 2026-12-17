import { env } from "@/config/env";
import { apiGet, apiPost } from "@/services/http";
import type { ApiResponse, PageResult, QueryParams } from "@/shared/types/api";
import { STUDIO_API_ROOT, STUDIO_LIBRARY_PAGE_SIZE } from "../model/constants";
import { normalizePagedResult } from "../model/studio.utils";
import type {
  AudioInput,
  HistoryItem,
  Human,
  Progress,
  Ticket,
  VideoInput,
  Voice,
} from "../model/types";

async function unwrap<T>(request: Promise<ApiResponse<T>>) {
  const response = await request;
  if (response?.code !== 200 || response.data == null) {
    throw new Error(response?.msg || "服务未返回有效数据");
  }
  return response.data;
}

export const studioApi = {
  voices(
    name = "",
    pageNum = 1,
    pageSize = STUDIO_LIBRARY_PAGE_SIZE,
  ): Promise<PageResult<Voice>> {
    return unwrap(
      apiGet<ApiResponse<PageResult<Voice>>>(`${STUDIO_API_ROOT}/timbre/list`, {
        name,
        pageNum,
        pageSize,
      }),
    ).then((page) => normalizePagedResult(page, pageNum, pageSize));
  },

  humans(
    tagList = "",
    pageNum = 1,
    pageSize = STUDIO_LIBRARY_PAGE_SIZE,
  ): Promise<PageResult<Human>> {
    return unwrap(
      apiGet<ApiResponse<PageResult<Human>>>(
        `${STUDIO_API_ROOT}/digital-human/list`,
        {
          tagList,
          pageNum,
          pageSize,
        },
      ),
    ).then((page) => normalizePagedResult(page, pageNum, pageSize));
  },

  linked(
    id: string,
    pageNum = 1,
    pageSize = STUDIO_LIBRARY_PAGE_SIZE,
  ): Promise<{ exclusives: Voice[]; generals: Voice[] }> {
    return unwrap(
      apiGet<ApiResponse<{ exclusives: Voice[]; generals: Voice[] }>>(
        `${STUDIO_API_ROOT}/digital-human/${encodeURIComponent(id)}/timbre`,
        { pageNum, pageSize },
      ),
    );
  },

  create(body: AudioInput | VideoInput): Promise<Ticket> {
    const path = "videoHumanId" in body ? "/create-task" : "/create-audio";
    return unwrap(
      apiPost<ApiResponse<Ticket>>(`${STUDIO_API_ROOT}${path}`, body),
    );
  },

  progress(taskId: string): Promise<Progress> {
    return unwrap(
      apiPost<ApiResponse<Progress>>(`${STUDIO_API_ROOT}/get-progress`, {
        taskId,
      }),
    );
  },

  restart(taskId: string): Promise<Ticket> {
    return unwrap(
      apiGet<ApiResponse<Ticket>>(`${STUDIO_API_ROOT}/restart`, { taskId }),
    );
  },

  sync(taskId: string, options: QueryParams): Promise<{ id: string }> {
    return unwrap(
      apiGet<ApiResponse<{ id: string }>>(`${STUDIO_API_ROOT}/syncToLibrary`, {
        ...options,
        taskId,
      }),
    );
  },

  async records(
    video: boolean,
    params: QueryParams,
  ): Promise<PageResult<HistoryItem>> {
    const list = video ? "mateHumanList" : "dubbingList";
    const result = await apiGet<PageResult<HistoryItem>>(
      `/admin/ns/fileRecord/${list}`,
      params,
    );
    if (
      !Array.isArray(result?.rows) ||
      (result.code !== undefined && result.code !== 200)
    ) {
      throw new Error(result?.msg || "无法读取生成记录");
    }
    return result;
  },
};

export async function streamVideo(
  input: VideoInput,
  signal: AbortSignal,
  update: (progress: Progress) => void,
) {
  const response = await fetch(`${env.apiBaseUrl}${STUDIO_API_ROOT}/generate`, {
    method: "POST",
    headers: {
      Accept: "text/event-stream",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
    signal,
  });
  if (
    !response.ok ||
    !response.body ||
    response.headers.get("content-type")?.includes("application/json")
  ) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.msg || "无法开启视频进度流");
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += done ? "\n\n" : value;
      let boundary;
      while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
        const lines = buffer.slice(0, boundary.index).split(/\r?\n/);
        buffer = buffer.slice(boundary.index + boundary[0].length);
        const event = lines
          .find((line) => line.startsWith("event:"))
          ?.slice(6)
          .trim();
        if (event !== "progress" && event !== "result" && event !== "error")
          continue;
        const text = lines
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (!text && event !== "error") continue;
        let data;
        try {
          data = JSON.parse(text);
        } catch {
          throw new Error((event === "error" && text) || "进度数据格式错误");
        }
        if (event === "error") {
          throw new Error(
            data?.msg || data?.message || String(data || "生成失败"),
          );
        }
        const progress: Progress = data.data ?? data;
        if (event === "result") progress.status = "SUCCESS";
        update(progress);
        if (progress.status === "SUCCESS" || progress.status === "FAIL") return;
      }
      if (done) throw new Error("进度连接已断开，请在生成记录中查询");
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
