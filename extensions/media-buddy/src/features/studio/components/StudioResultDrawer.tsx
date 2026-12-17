import { DubbingReference } from "./DubbingReference";
import { useEffect, useState } from "react";
import {
  Drawer,
  ErrorBanner,
  Field,
  ProgressBar,
  SelectMenu,
  type SelectOption,
} from "@/components/ui";
import { PROGRESS_LABELS } from "../model/constants";
import { fields } from "../model/studio.utils";
import type {
  AudioInput,
  Progress,
  StudioAction,
  StudioQuery,
} from "../model/types";
import { StudioInputs } from "./StudioInputs";

const SCOPE_OPTIONS: SelectOption[] = [
  { value: "PERSONAL", label: "个人库" },
  { value: "PUBLIC", label: "公共库" },
];

const SOURCE_TYPE_OPTIONS: SelectOption[] = [
  { value: "scene", label: "镜头" },
  { value: "interview", label: "采访" },
];

type StudioResultDrawerProps = {
  submitted?: AudioInput;
  video: boolean;
  open: boolean;
  busy: boolean;
  progress: Progress | null;
  pending: boolean;
  taskId?: string;
  error: string;
  notice: string;
  action: StudioAction | null;
  syncDone: boolean;
  canAbort: boolean;
  onClose: () => void;
  onAbort: () => void;
  onRequery: (taskId: string) => void;
  onActionChange: (action: StudioAction) => void;
  onRestart: (taskId: string) => void;
  onSync: (taskId: string, data: StudioQuery) => void;
};

export function StudioResultDrawer({
  submitted,
  video,
  open,
  busy,
  progress,
  pending,
  taskId,
  error,
  notice,
  action,
  syncDone,
  canAbort,
  onClose,
  onAbort,
  onRequery,
  onActionChange,
  onRestart,
  onSync,
}: StudioResultDrawerProps) {
  const [scope, setScope] = useState("PERSONAL");
  const [sourceType, setSourceType] = useState("scene");

  useEffect(() => {
    if (action !== "sync") {
      setScope("PERSONAL");
      setSourceType("scene");
    }
  }, [action]);

  return (
    <Drawer
      open={open}
      title={video ? "数字人视频" : "独立配音"}
      onClose={onClose}
    >
      <div className="studio-stack">
        {busy && !progress && <p>正在提交，请稍候…</p>}
        {canAbort && (
          <button className="text-btn" onClick={onAbort}>
            停止接收进度（任务仍可能继续）
          </button>
        )}
        {progress && (
          <>
            <strong role="status">
              {PROGRESS_LABELS[progress.status] || "查询中"}{" "}
              {pending && progress.progress != null
                ? progress.progress + "%"
                : ""}
            </strong>
            {taskId && <small>任务 ID {taskId}</small>}
            {pending && progress.progress != null && (
              <ProgressBar value={progress.progress} />
            )}
            {progress.msg && <p>{progress.msg}</p>}
            {progress.status === "SUCCESS" &&
              progress.mediaUrl &&
              (video ? (
                <video controls playsInline src={progress.mediaUrl} />
              ) : (
                <audio controls src={progress.mediaUrl} />
              ))}
            {submitted && progress.status === "SUCCESS" && (
              <DubbingReference busy={busy} input={submitted} taskId={taskId} />
            )}
            {taskId && !busy && (
              <div className="studio-line">
                <button
                  className="btn btn-ghost"
                  onClick={() => onRequery(taskId)}
                >
                  重新查询
                </button>
                {video && !pending && (
                  <button
                    className="btn btn-ghost"
                    onClick={() => onActionChange("restart")}
                  >
                    重新生成
                  </button>
                )}
                {video && progress.status === "SUCCESS" && (
                  <button
                    className="btn btn-primary"
                    disabled={syncDone}
                    onClick={() => onActionChange("sync")}
                  >
                    同步媒资库
                  </button>
                )}
              </div>
            )}
            {action === "restart" && taskId && (
              <>
                <p>将使用原参数创建新视频任务。</p>
                <button
                  disabled={busy}
                  className="btn btn-primary"
                  onClick={() => onRestart(taskId)}
                >
                  确认重新生成
                </button>
              </>
            )}
            {action === "sync" && taskId && (
              <form
                className="studio-stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  onSync(taskId, {
                    ...fields(event.currentTarget),
                    scope,
                    sourceType,
                  });
                }}
              >
                <Field label="目标库">
                  <SelectMenu
                    value={scope}
                    options={SCOPE_OPTIONS}
                    onChange={setScope}
                    ariaLabel="目标库"
                  />
                </Field>
                <Field label="素材类型">
                  <SelectMenu
                    value={sourceType}
                    options={SOURCE_TYPE_OPTIONS}
                    onChange={setSourceType}
                    ariaLabel="素材类型"
                  />
                </Field>
                <StudioInputs
                  items={{
                    name: "素材名（默认原文件名）",
                    tags: "标签",
                    description: "描述",
                    libraryId: "指定资源库 ID（可选）",
                    directoryId: "目录 ID（默认根目录）",
                  }}
                />
                <button disabled={busy} className="btn btn-primary">
                  确认入库
                </button>
              </form>
            )}
          </>
        )}
        {error && <ErrorBanner message={error} />}
        {notice && <p role="status">{notice}</p>}
      </div>
    </Drawer>
  );
}
