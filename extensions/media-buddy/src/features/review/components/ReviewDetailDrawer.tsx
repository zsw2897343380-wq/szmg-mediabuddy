import { useRef } from "react";
import {
  Drawer,
  EmptyBlock,
  ErrorBanner,
  LoadingBlock,
  NoticeBanner,
} from "@/components/ui";
import { formatSize } from "@/shared/utils/format";
import { getCurrentReviewNode, getFlowLabel } from "../model/review.utils";
import type {
  ReviewComment,
  ReviewCommentForm,
  ReviewDecisionAction,
  ReviewDetail,
} from "../model/types";
import { ReviewCommentSection } from "./ReviewCommentSection";
import { ReviewDecisionPanel } from "./ReviewDecisionPanel";
import { ReviewTimeline } from "./ReviewTimeline";

interface ReviewDetailDrawerProps {
  open: boolean;
  detail: ReviewDetail | null;
  comments: ReviewComment[];
  loading: boolean;
  notice: string;
  error: string;
  busy: boolean;
  onClose: () => void;
  onRetry?: () => void;
  onDecide: (
    action: ReviewDecisionAction,
    message: string,
    nodeCode: string | undefined,
  ) => Promise<boolean>;
  onAddComment: (form: ReviewCommentForm) => Promise<boolean>;
}

export function ReviewDetailDrawer({
  open,
  detail,
  comments,
  loading,
  notice,
  error,
  busy,
  onClose,
  onRetry,
  onDecide,
  onAddComment,
}: ReviewDetailDrawerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const file = detail?.fileResourceVo;
  const currentNode = getCurrentReviewNode(detail);
  const node = detail?.nodeStatusVo ?? currentNode;

  const seekTo = (seconds: number | undefined) => {
    if (!videoRef.current || seconds === undefined) return;
    videoRef.current.currentTime = seconds;
    void videoRef.current.play().catch(() => undefined);
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={file?.name || (loading ? "加载中…" : "审核详情")}
      wide
    >
      {loading && !detail ? (
        <LoadingBlock />
      ) : (
        <div className="detail-stack">
          {error ? <ErrorBanner message={error} onRetry={onRetry} /> : null}
          {notice ? <NoticeBanner>{notice}</NoticeBanner> : null}

          {detail && file ? (
            <>
              {file.previewFileIdUrl || file.fileIdUrl ? (
                <video
                  ref={videoRef}
                  className="video-preview"
                  controls
                  playsInline
                  preload="metadata"
                  src={file.previewFileIdUrl || file.fileIdUrl}
                />
              ) : null}

              <div className="detail-meta-grid">
                <div>
                  <span>当前节点</span>
                  <strong>{node?.nodeName || "暂无待处理节点"}</strong>
                </div>
                <div>
                  <span>流程状态</span>
                  <strong>{node ? getFlowLabel(node) : "—"}</strong>
                </div>
                <div>
                  <span>文件 ID</span>
                  <strong className="mono">{file.id || "—"}</strong>
                </div>
                <div>
                  <span>文件大小</span>
                  <strong>{formatSize(file.fileSize)}</strong>
                </div>
                <div>
                  <span>创建时间</span>
                  <strong>{file.createTime || "—"}</strong>
                </div>
                <div>
                  <span>更新时间</span>
                  <strong>{file.updateTime || "—"}</strong>
                </div>
              </div>

              <ReviewDecisionPanel
                fileId={file.id}
                currentNode={currentNode}
                busy={busy}
                onDecide={onDecide}
              />

              <ReviewCommentSection
                fileId={file.id}
                comments={comments}
                busy={busy}
                onAddComment={onAddComment}
                onSeek={seekTo}
              />

              <ReviewTimeline history={detail.flowHisTaskVos ?? []} />
            </>
          ) : !error && !notice ? (
            <EmptyBlock
              title="未找到该审核任务"
              hint="文件可能已移除，或链接地址有误"
            />
          ) : null}
        </div>
      )}
    </Drawer>
  );
}
