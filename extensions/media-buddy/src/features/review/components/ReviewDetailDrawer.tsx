import { ReferenceAction } from "@/components/ui/ReferenceAction";
import { referenceFields } from "@/services/mediaReference";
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

              <ReferenceAction
                key={file.id}
                disabled={busy || loading}
                snapshot={{
                  kind: "review",
                  sourceId: file.id,
                  title: file.name || file.id,
                  fields: referenceFields({
                    文件编号: file.id,
                    当前节点: node?.nodeName,
                    审核状态: node && getFlowLabel(node),
                    当前意见: node?.message,
                    审核记录: detail.flowHisTaskVos?.map((n) => ({
                      节点: n.nodeName,
                      状态: getFlowLabel(n),
                      意见: n.message,
                      时间: n.updateTime || n.createTime,
                    })),
                    批注: (comments.length ? comments : detail.commentVos)?.map(
                      (c) => ({
                        时间点: c.timePoint,
                        内容: c.content,
                        类型: c.commentType,
                      }),
                    ),
                  }),
                }}
              >
                分析整改建议
              </ReferenceAction>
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
