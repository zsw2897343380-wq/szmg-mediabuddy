import { useEffect, useState } from "react";
import { Drawer } from "@/components/ui";
import { MobileHeader } from "@/components/layout/MobileHeader";
import { getErrorMessage } from "@/services/http";
import { studioApi } from "../api/studio.api";
import { VoiceEditor } from "../components/VoiceEditor";
import { StudioHistoryPanel } from "../components/StudioHistoryPanel";
import { StudioResultDrawer } from "../components/StudioResultDrawer";
import { useStudioRecords } from "../hooks/useStudioQueries";
import {
  STUDIO_POLL_INTERVAL,
  STUDIO_POLL_MAX_ATTEMPTS,
} from "../model/constants";
import { isPendingStatus } from "../model/studio.utils";
import type {
  HistoryItem,
  Progress,
  StudioAction,
  StudioQuery,
  AudioInput,
} from "../model/types";

export default function StudioPage() {
  const [submitted, setSubmitted] = useState<{
    id: string;
    input: AudioInput;
  }>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState<StudioQuery>({});
  const [progress, setProgress] = useState<Progress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [action, setAction] = useState<StudioAction | null>(null);
  const [notice, setNotice] = useState("");
  const [syncDone, setSyncDone] = useState(false);
  const records = useStudioRecords(false, query, page);
  const refresh = records.refresh;

  const taskId = progress?.taskId;
  const pending = isPendingStatus(progress?.status);

  useEffect(() => {
    if (!taskId || !pending || busy || error) return;
    let stopped = false;
    let timer: number;
    let attempts = 0;

    async function poll(id: string) {
      try {
        const result = await studioApi.progress(id);
        if (stopped) return;
        setProgress({ ...result, taskId: id });
        if (result.status === "SUCCESS" || result.status === "FAIL") {
          void refresh();
          return;
        }
        if (++attempts >= STUDIO_POLL_MAX_ATTEMPTS) {
          throw new Error("已暂停自动查询，可稍后从记录中查看");
        }
        timer = window.setTimeout(() => void poll(id), STUDIO_POLL_INTERVAL);
      } catch (err) {
        if (!stopped) setError(getErrorMessage(err));
      }
    }

    void poll(taskId);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [taskId, pending, busy, error, refresh, retry]);

  function open(id: string, item?: HistoryItem) {
    setRetry((value) => value + 1);
    setError("");
    setNotice("");
    if (item || id !== taskId) setSyncDone(false);
    setAction(null);
    setProgress(
      item?.file && String(item.process) === "1"
        ? { taskId: id, status: "SUCCESS", mediaUrl: item.file }
        : { taskId: id, status: "COMMIT" },
    );
  }

  async function run(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
      void refresh();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function submit(input: AudioInput) {
    setProgress(null);
    setSyncDone(false);
    void run(async () => {
      const result = await studioApi.create(input);
      if (!result.taskId) throw new Error("未返回任务 ID，请先检查生成记录");
      setSubmitted({ id: result.taskId, input });
      open(result.taskId);
    });
  }

  function closeDrawer() {
    if (busy) return;
    setProgress(null);
    setError("");
    setAction(null);
  }

  function restartTask(id: string) {
    void run(async () => {
      const result = await studioApi.restart(id);
      if (!result.taskId) throw new Error("未返回新任务 ID");
      open(result.taskId);
    });
  }

  function syncTask(id: string, data: StudioQuery) {
    void run(async () => {
      await studioApi.sync(id, data);
      setAction(null);
      setNotice("已同步至媒资库");
      setSyncDone(true);
    });
  }

  return (
    <div className="page-stack voice-page">
      <MobileHeader
        title="AI 配音"
        action={
          <button
            type="button"
            className="module-header-action"
            onClick={() => setHistoryOpen(true)}
          >
            记录
          </button>
        }
      />
      <VoiceEditor busy={busy} submit={submit} />
      <Drawer
        open={historyOpen}
        title="生成记录"
        onClose={() => setHistoryOpen(false)}
      >
        <StudioHistoryPanel
          video={false}
          records={records}
          page={page}
          busy={busy}
          onPageChange={setPage}
          onSearch={(next) => {
            setPage(1);
            setQuery(next);
          }}
          onReset={() => {
            setPage(1);
            setQuery({});
          }}
          onOpen={(id, item) => {
            setHistoryOpen(false);
            open(id, item);
          }}
        />
      </Drawer>
      <StudioResultDrawer
        submitted={
          submitted && submitted.id === taskId ? submitted.input : undefined
        }
        video={false}
        open={busy || !!progress || !!error}
        busy={busy}
        progress={progress}
        pending={pending}
        taskId={taskId}
        error={error}
        notice={notice}
        action={action}
        syncDone={syncDone}
        canAbort={false}
        onClose={closeDrawer}
        onAbort={closeDrawer}
        onRequery={open}
        onActionChange={setAction}
        onRestart={restartTask}
        onSync={syncTask}
      />
    </div>
  );
}
