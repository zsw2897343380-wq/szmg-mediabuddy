import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CheckCircle2,
  Clapperboard,
  Clock3,
  FileVideo2,
  ListChecks,
  MessageSquarePlus,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Undo2,
  UserRound,
} from "lucide-react";
import { apiGet, apiPost, errorMessage } from "../api";
import type {
  R,
  ReviewComment,
  ReviewDetail,
  ReviewNode,
  ReviewTaskRow,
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
  formatSize,
} from "../ui";

const PAGE_SIZE = 10;

type ReviewTab =
  | "taskList"
  | "taskList/all"
  | "getReviewFinish"
  | "getReviewCurrent"
  | "getAllReviewTasks";

const TABS: { key: ReviewTab; label: string; hint: string }[] = [
  { key: "taskList", label: "我的待办", hint: "分配给我的待审" },
  { key: "taskList/all", label: "全部待办", hint: "租户内全部待审" },
  { key: "getReviewFinish", label: "我的已办", hint: "我已处理的审核" },
  { key: "getReviewCurrent", label: "我发起的", hint: "由我发起的流程" },
  { key: "getAllReviewTasks", label: "全部任务", hint: "待办与已办合集" },
];

function unwrapReviewPage(payload: unknown): { total: number; rows: ReviewTaskRow[] } {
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

function flowTone(status: string | undefined): "green" | "red" | "amber" | "blue" | "neutral" {
  if (!status) return "neutral";
  const value = status.toLowerCase();
  if (["pass", "approved", "completed", "done"].includes(value)) return "green";
  if (["reject", "rejected", "back", "terminated"].includes(value)) return "red";
  if (["waiting", "pending", "todo"].includes(value)) return "amber";
  if (["running", "processing"].includes(value)) return "blue";
  return "neutral";
}

function flowLabel(node: ReviewNode): string {
  const status = node.flowStatus?.toLowerCase();
  if (["pass", "approved", "completed", "done"].includes(status ?? "")) return "已通过";
  if (["reject", "rejected", "back"].includes(status ?? "")) return "已驳回";
  if (["waiting", "pending", "todo"].includes(status ?? "")) return "待处理";
  return node.flowStatus || node.flowStatusName || "未知";
}

function commentTypeLabel(type: string | undefined): string {
  if (type === "1") return "建议";
  if (type === "2") return "提示";
  if (type === "3") return "修改";
  return type || "评论";
}

function formatTimepoint(seconds: number | undefined): string {
  if (seconds === undefined || seconds === null) return "00:00";
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

function currentReviewNode(detail: ReviewDetail | null): ReviewNode | null {
  if (!detail) return null;
  if (detail.nodeStatusVo) return detail.nodeStatusVo;
  const history = detail.flowHisTaskVos ?? [];
  return (
    history.find((node) => ["waiting", "pending", "todo"].includes(node.flowStatus ?? "")) ??
    null
  );
}

export default function ReviewPage() {
  const [activeTab, setActiveTab] = useState<ReviewTab>("taskList");
  const [pageNum, setPageNum] = useState(1);
  const [page, setPage] = useState<{ total: number; rows: ReviewTaskRow[] }>({
    total: 0,
    rows: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [comments, setComments] = useState<ReviewComment[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [startForm, setStartForm] = useState({ fileId: "", fileName: "" });
  const [decisionMessage, setDecisionMessage] = useState("");
  const [backNodeCode, setBackNodeCode] = useState("");
  const [commentForm, setCommentForm] = useState({
    timePoint: "",
    content: "",
    commentType: "1",
  });
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const navigate = useNavigate();
  const { fileId } = useParams();

  const loadList = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await apiGet<R<unknown>>(`/review/${activeTab}`, {
        pageNum,
        pageSize: PAGE_SIZE,
      });
      setPage(unwrapReviewPage(result));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeTab, pageNum]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const loadDetail = useCallback(async () => {
    if (!fileId) {
      setDetail(null);
      setComments([]);
      return;
    }
    setDetailLoading(true);
    setError("");
    try {
      const [infoResult, commentResult] = await Promise.all([
        apiGet<R<ReviewDetail>>("/review/getVideoReviewInfo", { filetId: fileId }),
        apiGet<R<ReviewComment[]>>("/review/comment/list", { fileId }),
      ]);
      setDetail(infoResult.data);
      setComments(
        [...(commentResult.data ?? [])].sort(
          (a, b) => (a.timePoint ?? 0) - (b.timePoint ?? 0),
        ),
      );
      const node = currentReviewNode(infoResult.data);
      setBackNodeCode(node?.nodeCode ?? "");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }, [fileId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const currentNode = useMemo(() => currentReviewNode(detail), [detail]);
  const file = detail?.fileResourceVo;
  const node = detail?.nodeStatusVo ?? currentNode;

  const decide = async (action: "pass" | "back") => {
    if (!file || !currentNode) {
      setError("当前视频没有可处理的审核节点");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        taskId: currentNode.taskId,
        message: decisionMessage.trim(),
        fileId: file.id,
        nodeCode: action === "back" ? backNodeCode || currentNode.nodeCode : currentNode.nodeCode,
      };
      const path = action === "pass" ? "/review/passReviewNode" : "/review/backReviewNode";
      const result = await apiPost<R<unknown>>(path, payload);
      if (result.code !== 200) {
        throw new Error(result.msg || "审批操作失败");
      }
      setNotice(action === "pass" ? "已通过当前审核节点，流程进入下一级。" : "已驳回当前审核节点。");
      setDecisionMessage("");
      setStartOpen(false);
      await Promise.all([loadDetail(), loadList()]);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const addComment = async (event: FormEvent) => {
    event.preventDefault();
    if (!file) return;
    const timePoint = Number(commentForm.timePoint);
    if (!commentForm.content.trim() || Number.isNaN(timePoint) || timePoint < 0) {
      setError("请填写有效的视频时间点（秒）和评论内容");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await apiPost<R<unknown>>("/review/comment", {
        fileId: file.id,
        timePoint,
        content: commentForm.content.trim(),
        commentType: commentForm.commentType,
      });
      if (result.code !== 200) throw new Error(result.msg || "评论提交失败");
      setCommentForm({ timePoint: "", content: "", commentType: "1" });
      const commentResult = await apiGet<R<ReviewComment[]>>("/review/comment/list", {
        fileId: file.id,
      });
      setComments(
        [...(commentResult.data ?? [])].sort(
          (a, b) => (a.timePoint ?? 0) - (b.timePoint ?? 0),
        ),
      );
      setNotice("时间点评论已添加");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const startWorkflow = async (event: FormEvent) => {
    event.preventDefault();
    if (!startForm.fileId.trim() || !startForm.fileName.trim()) {
      setError("请填写视频文件 ID 和文件名");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await apiGet<R<unknown>>("/review/startWorkFlow", {
        fileId: startForm.fileId.trim(),
        fileName: startForm.fileName.trim(),
      });
      if (result.code !== 200) throw new Error(result.msg || "发起审核流程失败");
      setNotice("审核流程已发起");
      setStartOpen(false);
      setStartForm({ fileId: "", fileName: "" });
      await loadList();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const seekTo = (seconds: number | undefined) => {
    if (!videoRef.current || seconds === undefined) return;
    videoRef.current.currentTime = seconds;
    void videoRef.current.play().catch(() => undefined);
  };

  const rows = page.rows;
  const waitingCount = rows.filter(
    (row) => row.nodeStatusVo?.flowStatus === "waiting",
  ).length;
  const finishedCount = rows.filter(
    (row) => row.nodeStatusVo?.flowStatus === "pass",
  ).length;

  return (
    <div className="page-stack">
      <div className="page-hero">
        <div>
          <span className="eyebrow">MODULE 04 · VIDEO REVIEW</span>
          <h1>视频审核</h1>
          <p>处理待审成片与审核流程，在视频时间点留下修改意见，支持通过与驳回流转。</p>
        </div>
        <div className="hero-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setStartOpen((prev) => !prev)}
          >
            <Clapperboard size={15} /> 发起审核流程
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void loadList()}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? "spin" : ""} /> 刷新
          </button>
        </div>
      </div>

      <div className="stat-grid">
        <StatCard label="当前列表" value={page.total} accent hint={TABS.find((tab) => tab.key === activeTab)?.hint} />
        <StatCard label="待处理" value={waitingCount} hint="当前页" />
        <StatCard label="已通过" value={finishedCount} hint="当前页" />
        <StatCard label="每页" value={PAGE_SIZE} hint="可切换分页查看" />
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadList()} /> : null}
      {notice ? (
        <div className="success-banner">
          <CheckCircle2 size={16} />
          <span>{notice}</span>
        </div>
      ) : null}

      {startOpen ? (
        <Panel>
          <SectionTitle title="按视频发起审核流程" subtitle="调用 startWorkFlow 创建审核流程" />
          <form className="filter-bar wrap" onSubmit={startWorkflow}>
            <input
              className="compact-input wide"
              value={startForm.fileId}
              onChange={(event) =>
                setStartForm((prev) => ({ ...prev, fileId: event.target.value }))
              }
              placeholder="视频文件 ID（fileId）"
            />
            <input
              className="compact-input wide"
              value={startForm.fileName}
              onChange={(event) =>
                setStartForm((prev) => ({ ...prev, fileName: event.target.value }))
              }
              placeholder="文件名（fileName）"
            />
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Send size={14} /> 提交
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setStartOpen(false)}
            >
              收起
            </button>
          </form>
        </Panel>
      ) : null}

      <Panel className="review-tabs-panel">
        <div className="mode-tabs wrap">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={activeTab === tab.key ? "active" : ""}
              onClick={() => {
                setActiveTab(tab.key);
                setPageNum(1);
              }}
            >
              {tab.label}
              <em>{tab.hint}</em>
            </button>
          ))}
        </div>
      </Panel>

      <Panel>
        {loading && !rows.length ? (
          <LoadingBlock label="正在读取审核任务…" />
        ) : rows.length === 0 ? (
          <EmptyBlock title="当前分类暂无审核任务" hint="切换上方标签或刷新查看最新数据" />
        ) : (
          <div className="review-list">
            {rows.map((row, index) => {
              const itemFile = row.fileResourceVo;
              const node = row.nodeStatusVo;
              const key = itemFile?.id || `${activeTab}-${pageNum}-${index}`;
              const hasVideo = Boolean(itemFile?.previewFileIdUrl || itemFile?.fileIdUrl);
              return (
                <button
                  key={key}
                  type="button"
                  className={`review-row${Boolean(itemFile?.id) && fileId === itemFile?.id ? " review-row-active" : ""}`}
                  onClick={() => itemFile?.id && navigate(`/review/${itemFile.id}`)}
                >
                  <div className="review-thumb">
                    {itemFile?.thumbnailIdUrl ? (
                      <img src={itemFile.thumbnailIdUrl} alt="" />
                    ) : hasVideo ? (
                      <FileVideo2 size={22} />
                    ) : (
                      <Clapperboard size={22} />
                    )}
                  </div>
                  <div className="review-main">
                    <div className="review-head">
                      <strong>{itemFile?.name || "未命名视频"}</strong>
                      <Badge tone={flowTone(node?.flowStatus)}>
                        {node?.flowStatus === "waiting"
                          ? "待审核"
                          : node?.flowStatus || "未发起"}
                      </Badge>
                    </div>
                    <div className="review-sub">
                      <span>
                        <ListChecks size={12} /> {node?.nodeName || "暂无节点"}
                      </span>
                      <span>
                        <Clock3 size={12} /> {itemFile?.createTime || "—"}
                      </span>
                      <span>{formatSize(itemFile?.fileSize)}</span>
                      <span className="mono">ID {itemFile?.id}</span>
                    </div>
                    {node?.approveName ? (
                      <div className="review-assignees">
                        <UserRound size={12} /> {node.approveName}
                      </div>
                    ) : null}
                  </div>
                  <ArrowLeft size={16} className="review-arrow" />
                </button>
              );
            })}
          </div>
        )}
        <Pagination
          page={pageNum}
          pageSize={PAGE_SIZE}
          total={page.total}
          onChange={setPageNum}
        />
      </Panel>

      <Drawer
        open={Boolean(fileId)}
        onClose={() => navigate("/review")}
        eyebrow="VIDEO REVIEW"
        title={file?.name || (detailLoading ? "加载中…" : "审核详情")}
        wide
      >
        {detailLoading && !detail ? (
          <LoadingBlock />
        ) : detail ? (
          <div className="detail-stack">
            {notice ? (
              <div className="success-banner">
                <CheckCircle2 size={16} />
                <span>{notice}</span>
              </div>
            ) : null}
            {file?.previewFileIdUrl || file?.fileIdUrl ? (
              <video
                ref={videoRef}
                className="video-preview"
                controls
                src={file?.previewFileIdUrl || file?.fileIdUrl}
              />
            ) : null}

            <div className="detail-meta-grid">
              <div>
                <span>当前节点</span>
                <strong>{node?.nodeName || "暂无待处理节点"}</strong>
              </div>
              <div>
                <span>流程状态</span>
                <strong>{node ? flowLabel(node) : "—"}</strong>
              </div>
              <div>
                <span>文件 ID</span>
                <strong className="mono">{file?.id || "—"}</strong>
              </div>
              <div>
                <span>文件大小</span>
                <strong>{formatSize(file?.fileSize)}</strong>
              </div>
              <div>
                <span>创建时间</span>
                <strong>{file?.createTime || "—"}</strong>
              </div>
              <div>
                <span>更新时间</span>
                <strong>{file?.updateTime || "—"}</strong>
              </div>
            </div>

            <div className="review-decision">
              <SectionTitle
                title="审核决策"
                subtitle={
                  currentNode
                    ? `当前节点：${currentNode.nodeName || "未命名"}（${currentNode.nodeCode || "—"}）`
                    : "当前没有可处理的审核节点"
                }
              />
              <Field label="审批备注">
                <textarea
                  rows={2}
                  value={decisionMessage}
                  onChange={(event) => setDecisionMessage(event.target.value)}
                  placeholder="填写通过或驳回说明"
                />
              </Field>
              <div className="form-grid two">
                <Field label="驳回节点 code" hint="驳回时回退到指定节点，留空使用当前节点">
                  <input
                    value={backNodeCode}
                    onChange={(event) => setBackNodeCode(event.target.value)}
                    placeholder={currentNode?.nodeCode || "nodeCode"}
                  />
                </Field>
                <div className="decision-buttons">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || !currentNode}
                    onClick={() => void decide("pass")}
                  >
                    <ShieldCheck size={15} /> 通过到下一级
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busy || !currentNode}
                    onClick={() => void decide("back")}
                  >
                    <Undo2 size={15} /> 驳回
                  </button>
                </div>
              </div>
            </div>

            <div>
              <SectionTitle
                title={`时间点评论（${comments.length}）`}
                subtitle="点击评论时间点可跳转到视频对应位置"
              />
              <form className="comment-form" onSubmit={addComment}>
                <div className="form-grid three">
                  <Field label="时间点（秒）">
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={commentForm.timePoint}
                      onChange={(event) =>
                        setCommentForm((prev) => ({
                          ...prev,
                          timePoint: event.target.value,
                        }))
                      }
                      placeholder="例如 12.5"
                    />
                  </Field>
                  <Field label="评论类型">
                    <select
                      value={commentForm.commentType}
                      onChange={(event) =>
                        setCommentForm((prev) => ({
                          ...prev,
                          commentType: event.target.value,
                        }))
                      }
                    >
                      <option value="1">建议</option>
                      <option value="2">提示</option>
                      <option value="3">修改</option>
                    </select>
                  </Field>
                  <Field label="评论内容">
                    <input
                      value={commentForm.content}
                      onChange={(event) =>
                        setCommentForm((prev) => ({ ...prev, content: event.target.value }))
                      }
                      placeholder="输入修改建议"
                    />
                  </Field>
                </div>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  <MessageSquarePlus size={15} /> 添加时间点评论
                </button>
              </form>

              <div className="comment-list">
                {comments.length === 0 ? (
                  <p className="muted-note">暂无评论，添加第一条时间点意见吧。</p>
                ) : (
                  comments.map((comment, index) => (
                    <button
                      key={comment.id || index}
                      type="button"
                      className="comment-row"
                      onClick={() => seekTo(comment.timePoint)}
                    >
                      <span className="comment-time">
                        <Play size={12} /> {formatTimepoint(comment.timePoint)}
                      </span>
                      <div className="comment-body">
                        <div>
                          <Badge tone="blue">{commentTypeLabel(comment.commentType)}</Badge>
                          <strong>{comment.createByName || comment.createBy || "审核人"}</strong>
                          <span>{comment.createTime || ""}</span>
                        </div>
                        <p>{comment.content || "（无内容）"}</p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>

            {detail.flowHisTaskVos?.length ? (
              <div>
                <SectionTitle title="流程记录" subtitle="按接口返回顺序展示" />
                <div className="timeline">
                  {detail.flowHisTaskVos.map((task, index) => (
                    <div key={task.id || index} className="timeline-item">
                      <span className={`timeline-dot timeline-${flowTone(task.flowStatus)}`} />
                      <div>
                        <div className="timeline-head">
                          <strong>{task.nodeName || "未命名节点"}</strong>
                          <Badge tone={flowTone(task.flowStatus)}>{flowLabel(task)}</Badge>
                        </div>
                        <div className="timeline-meta">
                          {task.approveName ? <span>处理人：{task.approveName}</span> : null}
                          {task.createTime ? <span>提交：{task.createTime}</span> : null}
                          {task.updateTime ? <span>处理：{task.updateTime}</span> : null}
                        </div>
                        {task.message ? <p className="timeline-msg">{task.message}</p> : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
