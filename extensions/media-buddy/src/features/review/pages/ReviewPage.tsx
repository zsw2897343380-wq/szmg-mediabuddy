import { MobileHeader } from "@/components/layout/MobileHeader";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Search } from "lucide-react";
import { ErrorBanner, NoticeBanner, Drawer } from "@/components/ui";
import { useAsyncAction } from "@/hooks/useAsyncAction";
import { getErrorMessage } from "@/services/http";
import { reviewApi } from "../api/review.api";
import { ReviewDetailDrawer } from "../components/ReviewDetailDrawer";
import { ReviewListPanel } from "../components/ReviewListPanel";
import { MediaPickerDrawer } from "@/features/media/components/MediaPickerDrawer";
import { StartWorkflowPanel } from "../components/StartWorkflowPanel";
import {
  useReviewComments,
  useReviewDetail,
  useReviewList,
} from "../hooks/useReviewQueries";
import { INITIAL_START_FORM, REVIEW_PAGE_SIZE } from "../model/constants";
import { getCurrentReviewNode, getFlowTone } from "../model/review.utils";
import type {
  ReviewCommentForm,
  ReviewDecisionAction,
  StartWorkflowForm,
} from "../model/types";

const STATUS_TABS = [
  { tone: "", label: "全部" },
  { tone: "amber", label: "待审核" },
  { tone: "green", label: "已通过" },
  { tone: "red", label: "已退回" },
] as const;

export default function ReviewPage() {
  const activeTab = "getAllReviewTasks";
  const [pageNum, setPageNum] = useState(1);
  const pageSize = REVIEW_PAGE_SIZE;
  const [rowFilter, setRowFilter] = useState("");
  const [search, setSearch] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [startOpen, setStartOpen] = useState(false);
  const [startForm, setStartForm] = useState<StartWorkflowForm>({
    ...INITIAL_START_FORM,
  });
  const { busy, run } = useAsyncAction();

  const navigate = useNavigate();
  const { fileId } = useParams();

  const listQuery = useReviewList(activeTab, pageNum, pageSize);
  const detailQuery = useReviewDetail(fileId);
  const commentsQuery = useReviewComments(fileId);

  useEffect(() => {
    setActionError("");
    setNotice("");
  }, [fileId]);

  const detail = detailQuery.data;
  const file = detail?.fileResourceVo;
  const currentNode = getCurrentReviewNode(detail);
  const comments = commentsQuery.data ?? [];

  const openDetail = (id: string) => {
    setActionError("");
    setNotice("");
    navigate(`/review/${id}`);
  };

  const closeDetail = () => {
    setActionError("");
    setNotice("");
    navigate("/review");
  };

  const handleDecide = async (
    action: ReviewDecisionAction,
    message: string,
    nodeCode: string | undefined,
  ): Promise<boolean> => {
    if (!file || !currentNode) {
      setActionError("当前视频没有可处理的审核节点");
      return false;
    }

    setActionError("");
    setNotice("");
    const result = await run(async () => {
      try {
        const payload = {
          taskId: currentNode.taskId,
          message,
          fileId: file.id,
          nodeCode: nodeCode || currentNode.nodeCode,
        };
        const response =
          action === "pass"
            ? await reviewApi.pass(payload)
            : await reviewApi.back(payload);
        if (response.code !== 200) {
          throw new Error(response.msg || "审批操作失败");
        }
        setNotice(
          action === "pass"
            ? "已通过当前审核节点，流程进入下一级。"
            : "已驳回当前审核节点。",
        );
        await Promise.all([
          detailQuery.refresh(),
          commentsQuery.refresh(),
          listQuery.refresh(),
        ]);
        return true;
      } catch (err) {
        setActionError(getErrorMessage(err));
        return false;
      }
    });
    return result ?? false;
  };

  const handleAddComment = async (
    form: ReviewCommentForm,
  ): Promise<boolean> => {
    if (!file) return false;
    const timePoint = Number(form.timePoint);
    if (
      !form.timePoint.trim() ||
      !form.content.trim() ||
      Number.isNaN(timePoint) ||
      timePoint < 0
    ) {
      setActionError("请填写有效的视频时间点（秒）和评论内容");
      return false;
    }

    setActionError("");
    setNotice("");
    const result = await run(async () => {
      try {
        const response = await reviewApi.addComment({
          fileId: file.id,
          timePoint,
          content: form.content.trim(),
          commentType: form.commentType,
        });
        if (response.code !== 200) {
          throw new Error(response.msg || "评论提交失败");
        }
        await commentsQuery.refresh();
        setNotice("时间点评论已添加");
        return true;
      } catch (err) {
        setActionError(getErrorMessage(err));
        return false;
      }
    });
    return result ?? false;
  };

  const handleStartWorkflow = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!startForm.fileId.trim() || !startForm.fileName.trim()) {
      setActionError("请填写视频文件 ID 和文件名");
      setNotice("");
      return;
    }

    setActionError("");
    setNotice("");
    await run(async () => {
      try {
        const response = await reviewApi.startWorkflow({
          fileId: startForm.fileId.trim(),
          fileName: startForm.fileName.trim(),
        });
        if (response.code !== 200) {
          throw new Error(response.msg || "发起审核流程失败");
        }
        setNotice("审核流程已发起");
        setStartOpen(false);
        setStartForm({ ...INITIAL_START_FORM });
        await listQuery.refresh();
      } catch (err) {
        setActionError(getErrorMessage(err));
      }
    });
  };

  const handleRetry = () => {
    void listQuery.refresh();
    if (fileId) {
      void detailQuery.refresh();
      void commentsQuery.refresh();
    }
  };

  const pageData = listQuery.data;
  const pageRows = pageData?.rows ?? [];
  const visibleRows = pageRows.filter((row) => {
    const matchesStatus =
      !rowFilter || getFlowTone(row.nodeStatusVo?.flowStatus) === rowFilter;
    const matchesSearch =
      !search.trim() ||
      row.fileResourceVo?.name
        ?.toLowerCase()
        .includes(search.trim().toLowerCase());
    return matchesStatus && matchesSearch;
  });
  // 列表页只展示列表错误与列表级操作错误；详情 / 评论错误只在抽屉内展示
  const pageQueryError = listQuery.error;
  const drawerQueryError =
    detailQuery.error || commentsQuery.error || listQuery.error;
  const pageError = actionError || pageQueryError;
  const drawerError = actionError || drawerQueryError;

  return (
    <div className="page-stack">
      <MobileHeader
        title="视频审核"
        action={
          <button
            type="button"
            className="module-header-action"
            onClick={() => setPickerOpen(true)}
          >
            导入
          </button>
        }
      />

      {!fileId && pageError ? (
        <ErrorBanner
          message={pageError}
          onRetry={pageQueryError ? handleRetry : undefined}
        />
      ) : null}
      {!fileId && notice ? <NoticeBanner>{notice}</NoticeBanner> : null}

      {pickerOpen && (
        <MediaPickerDrawer
          open
          title="从媒资库导入视频"
          scope="PERSONAL"
          mediaType="video"
          onClose={() => setPickerOpen(false)}
          onConfirm={(items) => {
            const item = items[0];
            if (!item) return;
            setStartForm({ fileId: item.id, fileName: item.name || "" });
            setPickerOpen(false);
            setStartOpen(true);
          }}
        />
      )}
      <Drawer
        open={startOpen}
        title="发起视频审核"
        onClose={() => setStartOpen(false)}
        sheet
      >
        {actionError && <ErrorBanner message={actionError} />}
        <StartWorkflowPanel
          form={startForm}
          busy={busy}
          onChange={(patch) => setStartForm((prev) => ({ ...prev, ...patch }))}
          onSubmit={handleStartWorkflow}
          onCollapse={() => setStartOpen(false)}
        />
      </Drawer>
      <div className="search-input">
        <Search size={16} />
        <input
          type="search"
          aria-label="搜索本页视频审核任务"
          placeholder="搜索本页视频审核任务"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <div className="mode-tabs" aria-label="筛选本页审核状态">
        {STATUS_TABS.map(({ tone, label }) => (
          <button
            type="button"
            key={label}
            className={rowFilter === tone ? "active" : ""}
            aria-pressed={rowFilter === tone}
            onClick={() => setRowFilter(tone)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="module-list-title">
        视频审核任务 <span>{pageData?.total ?? ""}</span>
      </div>
      <ReviewListPanel
        pageData={pageData ? { ...pageData, rows: visibleRows } : null}
        loading={listQuery.loading}
        activeTab={activeTab}
        pageNum={pageNum}
        pageSize={pageSize}
        activeFileId={fileId}
        emptyTitle={rowFilter || search ? "本页没有匹配的审核任务" : undefined}
        onOpen={openDetail}
        onPageChange={(nextPage) => {
          setPageNum(nextPage);
        }}
      />

      <ReviewDetailDrawer
        open={Boolean(fileId)}
        detail={detail}
        comments={comments}
        loading={detailQuery.loading}
        notice={notice}
        error={drawerError}
        busy={busy}
        onClose={closeDetail}
        onRetry={drawerQueryError ? handleRetry : undefined}
        onDecide={handleDecide}
        onAddComment={handleAddComment}
      />
    </div>
  );
}
