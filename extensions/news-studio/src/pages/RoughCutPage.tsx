import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  FileVideo2,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Scissors,
  Wand2,
} from "lucide-react";
import { apiGet, apiPost, errorMessage } from "../api";
import type {
  NotReadyItem,
  R,
  RoughCutTask,
  TableData,
} from "../types";
import {
  Badge,
  Drawer,
  EmptyBlock,
  ErrorBanner,
  Field,
  LoadingBlock,
  Pagination,
  Panel,
  SectionTitle,
  StatCard,
} from "../ui";

const PAGE_SIZE = 8;

function taskStatus(status: string | undefined): {
  label: string;
  tone: "neutral" | "green" | "amber" | "red" | "blue";
  active: boolean;
} {
  switch (status) {
    case "completed":
      return { label: "已完成", tone: "green", active: false };
    case "running":
    case "processing":
      return { label: "运行中", tone: "blue", active: true };
    case "pending":
    case "queued":
      return { label: "排队中", tone: "amber", active: true };
    case "failed":
    case "error":
      return { label: "失败", tone: "red", active: false };
    case "timeout":
      return { label: "超时", tone: "red", active: false };
    case "completed_without_result":
      return { label: "完成无结果", tone: "amber", active: false };
    default:
      return { label: status || "未知", tone: "neutral", active: false };
  }
}

function splitIds(value: string): string[] {
  return value
    .split(/[\s,，;；]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function ProgressBar({ value }: { value: number }) {
  const safe = Math.max(0, Math.min(100, value));
  return (
    <div className="progress-track" aria-label={`进度 ${safe}%`}>
      <div className="progress-fill" style={{ width: `${safe}%` }} />
    </div>
  );
}

export default function RoughCutPage() {
  const [list, setList] = useState<TableData<RoughCutTask> | null>(null);
  const [recentTags, setRecentTags] = useState<RoughCutTask[]>([]);
  const [taskType, setTaskType] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [pageNum, setPageNum] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [notReady, setNotReady] = useState<NotReadyItem[]>([]);
  const [byAlgo, setByAlgo] = useState("");
  const [detail, setDetail] = useState<RoughCutTask | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [form, setForm] = useState({
    textResourceId: "",
    audioResourceId: "",
    audioSrtResourceId: "",
    sceneResourceIds: "",
    interResourceIds: "",
    publicSceneResourceIds: "",
  });
  const navigate = useNavigate();
  const { taskId } = useParams();

  const loadList = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await apiGet<TableData<RoughCutTask>>("/rough-cut/task/list", {
        taskType,
        status: statusFilter,
        pageNum,
        pageSize: PAGE_SIZE,
      });
      setList(result);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [taskType, statusFilter, pageNum]);

  const loadRecentTags = useCallback(async () => {
    try {
      const result = await apiGet<R<RoughCutTask[]>>("/rough-cut/task/tag/recent");
      setRecentTags(result.data ?? []);
    } catch {
      // Non-critical card.
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    void loadRecentTags();
  }, [loadRecentTags]);

  const loadDetail = useCallback(async () => {
    if (!taskId) {
      setDetail(null);
      return;
    }
    setDetailLoading(true);
    try {
      const result = await apiGet<R<RoughCutTask>>(`/rough-cut/task/${taskId}`);
      setDetail(result.data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (!taskId || !detail) return;
    const state = taskStatus(detail.status);
    if (!state.active) return;
    const timer = window.setInterval(() => {
      void loadDetail();
      void loadList();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [taskId, detail, loadDetail, loadList]);

  const createTask = async (event: FormEvent) => {
    event.preventDefault();
    const payload: Record<string, unknown> = {};
    if (form.textResourceId.trim()) payload.textResourceId = form.textResourceId.trim();
    if (form.audioResourceId.trim()) payload.audioResourceId = form.audioResourceId.trim();
    if (form.audioSrtResourceId.trim())
      payload.audioSrtResourceId = form.audioSrtResourceId.trim();
    const scene = splitIds(form.sceneResourceIds);
    if (scene.length) payload.sceneResourceIds = scene;
    const inter = splitIds(form.interResourceIds);
    if (inter.length) payload.interResourceIds = inter;
    const publicScene = splitIds(form.publicSceneResourceIds);
    if (publicScene.length) payload.publicSceneResourceIds = publicScene;

    if (!Object.keys(payload).length) {
      setError("请至少填写一个素材 ID 后再创建粗剪任务");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    setNotReady([]);
    try {
      const result = await apiPost<R<RoughCutTask | NotReadyItem[]>>(
        "/rough-cut/roughCut",
        payload,
      );
      if (result.code === 601) {
        const items = Array.isArray(result.data) ? result.data : [];
        setNotReady(items);
        setNotice(result.msg || "部分素材尚未就绪，请稍后再试。");
      } else if (result.code === 200 && result.data && !Array.isArray(result.data)) {
        const task = result.data;
        setNotice(`粗剪任务已创建：${task.id}`);
        setForm({
          textResourceId: "",
          audioResourceId: "",
          audioSrtResourceId: "",
          sceneResourceIds: "",
          interResourceIds: "",
          publicSceneResourceIds: "",
        });
        void loadList();
        void loadRecentTags();
        if (task.id) navigate(`/rough-cut/task/${task.id}`);
      } else {
        setNotice(result.msg || "已提交任务请求");
        void loadList();
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const retryTag = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      const result = await apiPost<R<unknown>>(`/rough-cut/task/tag/${id}/retry`);
      setNotice(result.msg || "已提交打标重试");
      void loadList();
      void loadRecentTags();
      if (taskId === id) void loadDetail();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const lookupByAlgo = async (event: FormEvent) => {
    event.preventDefault();
    const key = byAlgo.trim();
    if (!key) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiGet<R<RoughCutTask>>(
        `/rough-cut/task/byAlgo/${encodeURIComponent(key)}`,
      );
      if (result.data?.id) {
        setByAlgo("");
        navigate(`/rough-cut/task/${result.data.id}`);
      } else {
        setNotice(result.msg || "未找到对应的任务");
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const rows = list?.rows ?? [];
  const detailState = taskStatus(detail?.status);
  const fileUrls = detail?.fileUrlList ?? [];
  const resultUrls = detail?.resultUrlList ?? [];
  const videoUrls = resultUrls.filter((url) => /\.(mp4|mov|webm)(\?|$)/i.test(url));
  const statusCounts = rows.reduce<Record<string, number>>((acc, row) => {
    const key = row.status || "unknown";
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="page-stack">
      <div className="page-hero">
        <div>
          <span className="eyebrow">MODULE 03 · ROUGH CUT</span>
          <h1>粗剪</h1>
          <p>提交文案、音频与镜头素材生成粗剪任务，实时追踪打标与粗剪进度，查看分段产出。</p>
        </div>
        <div className="hero-actions">
          <form className="algo-lookup" onSubmit={lookupByAlgo}>
            <input
              value={byAlgo}
              onChange={(event) => setByAlgo(event.target.value)}
              placeholder="按算法任务 ID 查询"
            />
            <button type="submit" className="btn btn-ghost" disabled={busy}>
              查询
            </button>
          </form>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              void loadList();
              void loadRecentTags();
            }}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? "spin" : ""} /> 刷新
          </button>
        </div>
      </div>

      <div className="stat-grid">
        <StatCard label="任务总数" value={list?.total ?? "—"} accent hint="当前任务类型" />
        <StatCard
          label="进行中"
          value={(statusCounts.running ?? 0) + (statusCounts.pending ?? 0)}
          hint="当前页"
        />
        <StatCard label="已完成" value={statusCounts.completed ?? 0} hint="当前页" />
        <StatCard label="近 24h 打标" value={recentTags.length} hint="可一键重试失败任务" />
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadList()} /> : null}

      {notice ? (
        <div className={notReady.length ? "warn-banner" : "success-banner"}>
          {notReady.length ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          <span>{notice}</span>
        </div>
      ) : null}

      {notReady.length ? (
        <Panel>
          <SectionTitle
            title="尚未就绪的素材"
            subtitle="以下素材还未完成打标或字幕未就绪，补齐后重新提交即可"
          />
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>素材 ID</th>
                  <th>名称</th>
                  <th>来源类型</th>
                  <th>打标状态</th>
                  <th>提示</th>
                </tr>
              </thead>
              <tbody>
                {notReady.map((item, index) => (
                  <tr key={`${item.resourceId}-${index}`}>
                    <td className="mono">{item.resourceId}</td>
                    <td>{item.name || "—"}</td>
                    <td>{item.sourceType || "—"}</td>
                    <td>
                      <Badge tone="amber">{item.tagStatus || "未知"}</Badge>
                    </td>
                    <td>{item.tip || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : null}

      <div className="roughcut-layout">
        <Panel className="create-panel">
          <SectionTitle
            title="创建粗剪任务"
            subtitle="填写素材 resourceId，多个镜头 ID 用逗号或换行分隔"
          />
          <form className="create-form" onSubmit={createTask}>
            <div className="form-grid two">
              <Field label="文案素材 ID">
                <input
                  value={form.textResourceId}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, textResourceId: event.target.value }))
                  }
                  placeholder="textResourceId"
                  inputMode="numeric"
                />
              </Field>
              <Field label="音频素材 ID">
                <input
                  value={form.audioResourceId}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, audioResourceId: event.target.value }))
                  }
                  placeholder="audioResourceId"
                  inputMode="numeric"
                />
              </Field>
              <Field label="音频字幕素材 ID" hint="可选">
                <input
                  value={form.audioSrtResourceId}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, audioSrtResourceId: event.target.value }))
                  }
                  placeholder="audioSrtResourceId"
                  inputMode="numeric"
                />
              </Field>
              <Field label="公共镜头 ID" hint="可选，多个用逗号分隔">
                <input
                  value={form.publicSceneResourceIds}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      publicSceneResourceIds: event.target.value,
                    }))
                  }
                  placeholder="publicSceneResourceIds"
                />
              </Field>
            </div>
            <Field label="镜头素材 ID" hint="sceneResourceIds，多个用逗号或换行分隔">
              <textarea
                rows={3}
                value={form.sceneResourceIds}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, sceneResourceIds: event.target.value }))
                }
                placeholder="例如：2117537011547103234, 2117537307228758018"
              />
            </Field>
            <Field label="采访素材 ID" hint="可选，interResourceIds">
              <textarea
                rows={2}
                value={form.interResourceIds}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, interResourceIds: event.target.value }))
                }
                placeholder="多个用逗号或换行分隔"
              />
            </Field>
            <button type="submit" className="btn btn-primary full" disabled={busy}>
              {busy ? <Loader2 size={15} className="spin" /> : <Wand2 size={15} />}
              提交粗剪任务
            </button>
          </form>
        </Panel>

        <div className="stack-16">
          <Panel>
            <SectionTitle
              title="任务列表"
              subtitle="支持按类型与状态筛选；进行中任务可点详情查看实时进度"
              action={
                <>
                  <select
                    value={taskType}
                    onChange={(event) => {
                      setTaskType(event.target.value);
                      setPageNum(1);
                    }}
                    aria-label="任务类型"
                  >
                    <option value="">全部类型</option>
                    <option value="rough_cut">粗剪 rough_cut</option>
                    <option value="tag">打标 tag</option>
                  </select>
                  <select
                    value={statusFilter}
                    onChange={(event) => {
                      setStatusFilter(event.target.value);
                      setPageNum(1);
                    }}
                    aria-label="任务状态"
                  >
                    <option value="">全部状态</option>
                    <option value="pending">排队中</option>
                    <option value="running">运行中</option>
                    <option value="completed">已完成</option>
                    <option value="failed">失败</option>
                    <option value="timeout">超时</option>
                  </select>
                </>
              }
            />
            {loading && !list ? (
              <LoadingBlock label="正在读取任务…" />
            ) : rows.length === 0 ? (
              <EmptyBlock title="暂无任务" hint="调整筛选条件，或在左侧提交新任务" />
            ) : (
              <div className="task-list">
                {rows.map((task) => {
                  const state = taskStatus(task.status);
                  const pct = Math.max(0, Math.min(100, task.progress ?? 0));
                  return (
                    <button
                      key={task.id}
                      type="button"
                      className={`task-row${taskId === task.id ? " task-row-active" : ""}`}
                      onClick={() => navigate(`/rough-cut/task/${task.id}`)}
                    >
                      <div className="task-icon">
                        {task.taskType === "tag" ? <Scissors size={17} /> : <FileVideo2 size={17} />}
                      </div>
                      <div className="task-main">
                        <div className="task-head">
                          <strong>
                            {task.taskType === "tag" ? "打标任务" : "粗剪任务"}
                            <span className="mono task-id">#{task.id}</span>
                          </strong>
                          <Badge tone={state.tone}>{state.label}</Badge>
                        </div>
                        <div className="task-sub">
                          <span>{task.currentStep || "等待调度"}</span>
                          <span>更新 {task.updateTime || task.createTime || "—"}</span>
                          {task.errorMsg ? <span className="text-red">{task.errorMsg}</span> : null}
                        </div>
                        <div className="task-progress">
                          <ProgressBar value={pct} />
                          <span>{pct}%</span>
                        </div>
                      </div>
                      {task.taskType === "tag" &&
                      (task.status === "failed" || task.status === "timeout") ? (
                        <span
                          className="btn btn-ghost btn-small"
                          role="button"
                          tabIndex={0}
                          onClick={(event) => {
                            event.stopPropagation();
                            void retryTag(task.id);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.stopPropagation();
                              void retryTag(task.id);
                            }
                          }}
                        >
                          <RotateCcw size={13} /> 重试
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}
            {list ? (
              <Pagination
                page={pageNum}
                pageSize={PAGE_SIZE}
                total={list.total}
                onChange={setPageNum}
              />
            ) : null}
          </Panel>

          <Panel>
            <SectionTitle
              title="近 24h 打标进度"
              subtitle="可轮询查看打标任务完成情况"
            />
            {recentTags.length === 0 ? (
              <EmptyBlock title="暂无打标任务" />
            ) : (
              <div className="tag-task-grid">
                {recentTags.map((task) => {
                  const state = taskStatus(task.status);
                  return (
                    <div key={task.id} className="tag-task-card">
                      <div className="tag-task-head">
                        <span className="mono">#{task.id}</span>
                        <Badge tone={state.tone}>{state.label}</Badge>
                      </div>
                      <div className="task-sub">
                        <span>{task.currentStep || "—"}</span>
                        <span>{(task.resourceIdList ?? []).length} 个素材</span>
                      </div>
                      <ProgressBar value={task.progress ?? 0} />
                      {(task.status === "failed" || task.status === "timeout") && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-small"
                          disabled={busy}
                          onClick={() => void retryTag(task.id)}
                        >
                          <RotateCcw size={13} /> 重试打标
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </div>
      </div>

      <Drawer
        open={Boolean(taskId)}
        onClose={() => navigate("/rough-cut")}
        eyebrow="ROUGH CUT TASK"
        title={
          detail
            ? `${detail.taskType === "tag" ? "打标任务" : "粗剪任务"} #${detail.id}`
            : detailLoading
              ? "加载中…"
              : "任务详情"
        }
        wide
      >
        {detailLoading && !detail ? (
          <LoadingBlock />
        ) : detail ? (
          <div className="detail-stack">
            <div className="task-detail-summary">
              <div>
                <Badge tone={detailState.tone}>{detailState.label}</Badge>
                <span className="mono">算法 ID {detail.algoTaskId || "—"}</span>
                <span>来源 {detail.sourceType || "—"}</span>
              </div>
              {taskId && (
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  onClick={() => void loadDetail()}
                  disabled={detailLoading}
                >
                  <RefreshCw size={13} className={detailLoading ? "spin" : ""} /> 同步进度
                </button>
              )}
            </div>
            <div className="task-detail-progress">
              <div>
                <span>当前步骤</span>
                <strong>{detail.currentStep || "等待调度"}</strong>
              </div>
              <div>
                <span>进度</span>
                <strong>{detail.progress ?? 0}%</strong>
              </div>
              <ProgressBar value={detail.progress ?? 0} />
            </div>
            {detail.errorMsg ? (
              <div className="error-banner">
                <AlertTriangle size={16} />
                <span>{detail.errorMsg}</span>
              </div>
            ) : null}
            <div className="detail-meta-grid">
              <div>
                <span>创建时间</span>
                <strong>{detail.createTime || "—"}</strong>
              </div>
              <div>
                <span>更新时间</span>
                <strong>{detail.updateTime || "—"}</strong>
              </div>
              <div>
                <span>素材数量</span>
                <strong>{detail.resourceIdList?.length ?? 0}</strong>
              </div>
            </div>

            {detail.roughCutResult?.subtitleUrl ? (
              <div className="info-banner">
                <span>字幕文件：</span>
                <a
                  href={detail.roughCutResult.subtitleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Play size={13} /> 打开字幕 URL
                </a>
              </div>
            ) : null}

            {videoUrls.length ? (
              <div>
                <h4 className="detail-label">粗剪成片预览（首个片段）</h4>
                <video className="video-preview" controls src={videoUrls[0]} />
              </div>
            ) : null}

            <div>
              <h4 className="detail-label">
                产出文件（{resultUrls.length}）
              </h4>
              {resultUrls.length ? (
                <div className="url-list">
                  {resultUrls.map((url, index) => (
                    <a
                      key={`${url}-${index}`}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="url-row"
                    >
                      <span className="mono">#{String(index + 1).padStart(2, "0")}</span>
                      <span>{url.split("/").slice(-2).join("/")}</span>
                    </a>
                  ))}
                </div>
              ) : (
                <p className="muted-note">暂无产出文件</p>
              )}
            </div>

            <div>
              <h4 className="detail-label">素材文件（{fileUrls.length}）</h4>
              {fileUrls.length ? (
                <div className="url-list">
                  {fileUrls.map((url, index) => (
                    <a
                      key={`${url}-${index}`}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="url-row"
                    >
                      <span className="mono">#{String(index + 1).padStart(2, "0")}</span>
                      <span>{url.split("/").slice(-2).join("/")}</span>
                    </a>
                  ))}
                </div>
              ) : (
                <p className="muted-note">暂无素材文件</p>
              )}
            </div>

            {detail.roughCutResult?.videoSegments?.length ? (
              <div>
                <h4 className="detail-label">
                  结构化分段（{detail.roughCutResult.videoSegments.length}）
                </h4>
                <pre className="json-preview">
                  {JSON.stringify(detail.roughCutResult.videoSegments.slice(0, 4), null, 2)}
                </pre>
              </div>
            ) : null}

            <p className="muted-note">
              <Clock3 size={12} /> 运行中的任务每 5 秒自动同步一次进度
            </p>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
