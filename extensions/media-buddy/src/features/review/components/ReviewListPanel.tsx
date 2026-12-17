import {
  ArrowLeft,
  Clapperboard,
  Clock3,
  FileVideo2,
  ListChecks,
  UserRound,
} from "lucide-react";
import {
  Badge,
  EmptyBlock,
  LoadingBlock,
  Pagination,
  Panel,
} from "@/components/ui";
import { formatSize } from "@/shared/utils/format";
import { getFlowDisplayStatus, getFlowTone } from "../model/review.utils";
import type { ReviewPageData, ReviewTab } from "../model/types";

interface ReviewListPanelProps {
  pageData: ReviewPageData | null;
  loading: boolean;
  activeTab: ReviewTab;
  pageNum: number;
  pageSize: number;
  activeFileId?: string;
  emptyTitle?: string;
  emptyHint?: string;
  onOpen: (fileId: string) => void;
  onPageChange: (page: number) => void;
}

export function ReviewListPanel({
  pageData,
  loading,
  activeTab,
  pageNum,
  pageSize,
  activeFileId,
  emptyTitle,
  emptyHint,
  onOpen,
  onPageChange,
}: ReviewListPanelProps) {
  const rows = pageData?.rows ?? [];

  return (
    <Panel>
      {loading && !pageData ? (
        <LoadingBlock label="正在读取审核任务…" />
      ) : rows.length === 0 ? (
        <EmptyBlock
          title={emptyTitle || "当前分类暂无审核任务"}
          hint={emptyHint || "切换上方标签或刷新查看最新数据"}
        />
      ) : (
        <div className="review-list">
          {rows.map((row, index) => {
            const itemFile = row.fileResourceVo;
            const node = row.nodeStatusVo;
            const key = itemFile?.id || `${activeTab}-${pageNum}-${index}`;
            const hasVideo = Boolean(
              itemFile?.previewFileIdUrl || itemFile?.fileIdUrl,
            );

            return (
              <button
                key={key}
                type="button"
                className={`review-row${itemFile?.id && activeFileId === itemFile.id ? " review-row-active" : ""}`}
                onClick={() => itemFile?.id && onOpen(itemFile.id)}
              >
                <span className="review-thumb">
                  {itemFile?.thumbnailIdUrl ? (
                    <img src={itemFile.thumbnailIdUrl} alt="" loading="lazy" />
                  ) : hasVideo ? (
                    <FileVideo2 size={22} />
                  ) : (
                    <Clapperboard size={22} />
                  )}
                </span>
                <span className="review-main">
                  <span className="review-head">
                    <strong>{itemFile?.name || "未命名视频"}</strong>
                    <Badge tone={getFlowTone(node?.flowStatus)}>
                      {getFlowDisplayStatus(node?.flowStatus)}
                    </Badge>
                  </span>
                  <span className="review-sub">
                    <span>
                      <ListChecks size={12} /> {node?.nodeName || "暂无节点"}
                    </span>
                    <span>
                      <Clock3 size={12} /> {itemFile?.createTime || "—"}
                    </span>
                    {itemFile?.fileSize != null && (
                      <span>{formatSize(itemFile.fileSize)}</span>
                    )}
                    {itemFile?.id && (
                      <span className="mono">ID {itemFile.id}</span>
                    )}
                  </span>
                  {node?.approveName ? (
                    <span className="review-assignees">
                      <UserRound size={12} /> {node.approveName}
                    </span>
                  ) : null}
                </span>
                <ArrowLeft size={16} className="review-arrow" />
              </button>
            );
          })}
        </div>
      )}

      {pageData ? (
        <Pagination
          page={pageNum}
          pageSize={pageSize}
          total={pageData.total}
          onChange={onPageChange}
        />
      ) : null}
    </Panel>
  );
}
