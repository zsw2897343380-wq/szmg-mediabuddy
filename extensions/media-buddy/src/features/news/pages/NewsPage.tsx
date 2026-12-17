import { MobileHeader } from "@/components/layout/MobileHeader";
import { useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import {
  EmptyBlock,
  Drawer,
  ErrorBanner,
  LoadingBlock,
  Pagination,
  Panel,
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/useAsyncAction";
import { getErrorMessage } from "@/services/http";
import { formatNumber } from "@/shared/utils/format";
import { newsApi } from "../api/news.api";
import { NewsCard } from "../components/NewsCard";
import { NewsDetailDrawer } from "../components/NewsDetailDrawer";
import { NewsFilterPanel } from "../components/NewsFilterPanel";
import { SourcePanel } from "../components/SourcePanel";
import { useNewsDetail } from "../hooks/useNewsDetail";
import { useNewsList } from "../hooks/useNewsList";
import { useNewsSources } from "../hooks/useNewsSources";
import { createInitialNewsFilters, NEWS_PAGE_SIZE } from "../model/constants";
import type { NewsConvertPayload, NewsFilters, NewsItem } from "../model/types";

export default function NewsPage() {
  const [filters, setFilters] = useState<NewsFilters>(createInitialNewsFilters);
  const [keywordDraft, setKeywordDraft] = useState("");
  const [sourceOpen, setSourceOpen] = useState(false);
  const [sourceKeyword, setSourceKeyword] = useState("");
  const [selected, setSelected] = useState<NewsItem | null>(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const { busy: actionBusy, run: runAction } = useAsyncAction();

  const navigate = useNavigate();
  const location = useLocation();
  const { newsId } = useParams();

  const listQuery = useNewsList(filters, NEWS_PAGE_SIZE);
  const sourcesQuery = useNewsSources();
  const detailQuery = useNewsDetail(newsId);

  const detail =
    detailQuery.data && String(detailQuery.data.id) === newsId
      ? detailQuery.data
      : null;
  useEffect(() => {
    if (detail) setSelected(detail);
  }, [detail]);

  useEffect(() => {
    if (newsId) return;
    setSelected(null);
    setNotice("");
    setActionError("");
  }, [newsId]);

  const openDetail = (item: NewsItem) => {
    setSelected(item);
    setNotice("");
    setActionError("");
    navigate(`/news/${item.id}`, { state: { fromNewsList: true } });
  };

  const closeDetail = () => {
    setNotice("");
    setActionError("");
    if (location.state?.fromNewsList) navigate(-1);
    else navigate("/news", { replace: true });
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const keyword = keywordDraft.trim();
    const changed = keyword !== filters.keyword || filters.pageNum !== 1;
    setFilters((prev) => ({ ...prev, keyword, pageNum: 1 }));
    // 参数未变化时 React 不会因 key 变化重新请求，因此点击“筛选”始终显式刷新
    if (!changed) void listQuery.refresh();
  };

  const patchFilter = (patch: Partial<NewsFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch, pageNum: patch.pageNum ?? 1 }));
  };

  const resetFilters = () => {
    setFilters(createInitialNewsFilters());
    setKeywordDraft("");
  };

  const handleIgnore = async () => {
    if (!selected) return;
    setActionError("");
    setNotice("");
    await runAction(async () => {
      try {
        await newsApi.ignore(selected.id);
        setSelected((prev) => (prev ? { ...prev, status: 2 } : prev));
        setNotice("已忽略该条资讯，可在「已忽略」筛选中回看。");
        void listQuery.refresh();
      } catch (err) {
        setActionError(getErrorMessage(err));
      }
    });
  };

  const handleConvert = async (
    payload: NewsConvertPayload | null,
  ): Promise<boolean> => {
    if (!selected) return false;
    setActionError("");
    setNotice("");
    const result = await runAction(async () => {
      try {
        const response = await newsApi.convert(selected.id, payload);
        const topicId = String(response.data ?? "");
        setSelected((prev) => (prev ? { ...prev, status: 1, topicId } : prev));
        setNotice(`转选题成功，新选题 ID：${topicId || "已创建"}`);
        void listQuery.refresh();
        return true;
      } catch (err) {
        setActionError(getErrorMessage(err));
        return false;
      }
    });
    return result ?? false;
  };

  const handleRetry = () => {
    void listQuery.refresh();
    if (newsId) void detailQuery.refresh();
  };

  const pageList = listQuery.data?.rows ?? [];
  const loading = listQuery.loading;
  // 列表页只展示列表错误；详情 / 操作错误仅在抽屉内展示，避免关闭抽屉后残留或闪现
  const pageError = listQuery.error;
  const drawerError = actionError || detailQuery.error;
  const sources = sourcesQuery.data;
  const sourceLabel =
    sources?.list.find((item) => item.sourceName === filters.sourceName)
      ?.name ?? filters.sourceName;
  const categoryLabel =
    sources?.categories.find((item) => item.code === filters.category)?.name ??
    filters.category;

  const sourcePanel = (
    <SourcePanel
      id="news-source-panel"
      sources={sourcesQuery.data}
      filters={filters}
      sourceKeyword={sourceKeyword}
      onSourceKeywordChange={setSourceKeyword}
      onPatchFilter={patchFilter}
    />
  );
  return (
    <div className="page-stack news-page">
      <MobileHeader
        title="资讯汇聚"
        action={
          <button
            type="button"
            className="mobile-icon-btn"
            onClick={() => void listQuery.refresh()}
            disabled={loading}
            aria-label="刷新资讯"
          >
            <RefreshCw size={18} />
          </button>
        }
      />
      <button
        type="button"
        className="module-picker"
        onClick={() => setSourceOpen(true)}
      >
        <span>
          <strong>官方信源资源库</strong>
          <small>
            {filters.sourceName || "中央、省级、副省级城市及深圳政务媒体"}
          </small>
        </span>
        <em>{sourcesQuery.data?.sourceTotalCount ?? ""} ›</em>
      </button>

      <NewsFilterPanel
        filters={filters}
        keywordDraft={keywordDraft}
        sourceLabel={sourceLabel}
        categoryLabel={categoryLabel}
        loading={loading}
        onKeywordDraftChange={setKeywordDraft}
        onSubmitSearch={submitSearch}
        onPatchFilter={patchFilter}
        onResetFilters={resetFilters}
      />

      <div className="news-layout">
        {!sourceOpen && (
          <aside className="desktop-sources">
            <div className="module-list-title">
              官方信源资源库 <span>{sourcesQuery.data?.sourceTotalCount}</span>
            </div>
            {sourcePanel}
          </aside>
        )}
        <Drawer
          open={sourceOpen}
          title="官方信源资源库"
          onClose={() => setSourceOpen(false)}
          sheet
        >
          {sourcePanel}
        </Drawer>

        <div className="stack-16">
          <div className="module-list-title">
            全部资讯 <span>{formatNumber(listQuery.data?.total)}</span>
          </div>
          {!newsId && pageError ? (
            <ErrorBanner message={pageError} onRetry={handleRetry} />
          ) : null}

          {loading && !listQuery.data ? (
            <Panel>
              <LoadingBlock label="正在拉取资讯列表…" />
            </Panel>
          ) : pageList.length === 0 ? (
            <Panel>
              <EmptyBlock
                title="没有符合条件的资讯"
                hint="尝试调整关键词、状态或信源筛选条件"
              />
            </Panel>
          ) : (
            <div
              className={`news-grid${loading ? " is-loading" : ""}`}
              aria-busy={loading}
            >
              {pageList.map((item) => (
                <NewsCard
                  key={item.id}
                  item={item}
                  active={selected?.id === item.id}
                  onOpen={openDetail}
                />
              ))}
            </div>
          )}

          {listQuery.data ? (
            <Panel className="pagination-panel">
              <Pagination
                page={filters.pageNum}
                pageSize={NEWS_PAGE_SIZE}
                total={listQuery.data.total}
                onChange={(pageNum) =>
                  setFilters((prev) => ({ ...prev, pageNum }))
                }
              />
            </Panel>
          ) : null}
        </div>
      </div>

      <NewsDetailDrawer
        open={Boolean(newsId)}
        selected={String(selected?.id) === newsId ? selected : null}
        referenceDetail={detailQuery.error ? null : detail}
        loading={detailQuery.loading}
        notice={notice}
        error={drawerError}
        actionBusy={actionBusy}
        onClose={closeDetail}
        onRetry={
          detailQuery.error ? () => void detailQuery.refresh() : undefined
        }
        onIgnore={handleIgnore}
        onConvert={handleConvert}
      />
    </div>
  );
}
