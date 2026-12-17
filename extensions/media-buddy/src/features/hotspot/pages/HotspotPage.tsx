import { MobileHeader } from "@/components/layout/MobileHeader";
import { useState, type FormEvent } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import {
  EmptyBlock,
  ErrorBanner,
  LoadingBlock,
  Pagination,
  Panel,
} from "@/components/ui";
import { formatNumber } from "@/shared/utils/format";
import { HotspotCard } from "../components/HotspotCard";
import { HotspotDetailDrawer } from "../components/HotspotDetailDrawer";
import { HotspotFilterPanel } from "../components/HotspotFilterPanel";
import { TickerPanel } from "../components/TickerPanel";
import { useHotspotDetail } from "../hooks/useHotspotDetail";
import { useHotspotList } from "../hooks/useHotspotList";
import {
  useHotspotCategories,
  useHotspotTicker,
} from "../hooks/useHotspotMeta";
import { HOTSPOT_PAGE_SIZE, INITIAL_HOTSPOT_FILTERS } from "../model/constants";
import type { HotspotFilters, HotspotMode } from "../model/types";

export default function HotspotPage() {
  const [mode, setMode] = useState<HotspotMode>("forecast");
  const [filters, setFilters] = useState<HotspotFilters>({
    ...INITIAL_HOTSPOT_FILTERS,
  });
  const [keywordDraft, setKeywordDraft] = useState("");

  const navigate = useNavigate();
  const location = useLocation();
  const { eventId } = useParams();

  const categoriesQuery = useHotspotCategories();
  const tickerQuery = useHotspotTicker();
  const listQuery = useHotspotList(mode, filters, HOTSPOT_PAGE_SIZE);
  const detailQuery = useHotspotDetail(eventId);

  const patchFilter = (next: Partial<HotspotFilters>) => {
    setFilters((prev) => ({ ...prev, ...next, pageNum: next.pageNum ?? 1 }));
  };

  const handleModeChange = (nextMode: HotspotMode) => {
    setMode(nextMode);
    patchFilter({ pageNum: 1 });
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const keyword = keywordDraft.trim();
    const changed = keyword !== filters.keyword || filters.pageNum !== 1;
    setFilters((prev) => ({ ...prev, keyword, pageNum: 1 }));
    // 参数未变化时显式刷新，保证点击“查询”始终会重新请求
    if (!changed) void listQuery.refresh();
  };

  const resetFilters = () => {
    const isDefault =
      JSON.stringify(filters) === JSON.stringify(INITIAL_HOTSPOT_FILTERS) &&
      keywordDraft.trim() === "";
    setFilters({ ...INITIAL_HOTSPOT_FILTERS });
    setKeywordDraft("");
    if (isDefault) void listQuery.refresh();
  };

  const refreshAll = () => {
    void listQuery.refresh();
    void tickerQuery.refresh();
  };

  const openEvent = (id: string) =>
    navigate(`/hotspot/events/${id}`, { state: { fromHotspotList: true } });
  const closeEvent = () => {
    if (location.state?.fromHotspotList) navigate(-1);
    else navigate("/hotspot", { replace: true });
  };

  const pageList = listQuery.data?.list ?? [];
  const loading = listQuery.loading;
  const currentDetail =
    String(detailQuery.data?.detail?.eventId) === eventId
      ? (detailQuery.data?.detail ?? null)
      : null;
  const detail = currentDetail && {
    ...currentDetail,
    heatChange:
      currentDetail.heatChange ??
      pageList.find((item) => String(item.eventId) === eventId)?.heatChange,
  };
  const trends = detailQuery.data?.trends ?? [];
  // 列表页与详情抽屉各自展示对应错误，避免关闭详情后错误提示闪现到列表页
  const pageError = listQuery.error;
  const drawerQueryError = detailQuery.error || listQuery.error;

  const handlePageRetry = () => {
    void listQuery.refresh();
  };

  const handleDrawerRetry = () => {
    void listQuery.refresh();
    if (eventId) void detailQuery.refresh();
  };

  return (
    <div className="page-stack">
      <MobileHeader
        title="热点助手"
        action={
          <button
            type="button"
            className="mobile-icon-btn"
            onClick={refreshAll}
            disabled={loading}
            aria-label="刷新热点"
          >
            <RefreshCw size={18} />
          </button>
        }
      />
      <p className="module-description">监测全网热点事件，发现潜在传播趋势</p>

      <TickerPanel ticker={tickerQuery.data} onOpenEvent={openEvent} />

      <HotspotFilterPanel
        id="hotspot-filter-panel"
        mode={mode}
        categories={categoriesQuery.data}
        filters={filters}
        keywordDraft={keywordDraft}
        onModeChange={handleModeChange}
        onKeywordDraftChange={setKeywordDraft}
        onSubmitSearch={submitSearch}
        onPatchFilter={patchFilter}
        onReset={resetFilters}
      />

      <div className="module-list-title">
        监测事件 <span>{formatNumber(listQuery.data?.total)}</span>
      </div>

      {!eventId && pageError ? (
        <ErrorBanner message={pageError} onRetry={handlePageRetry} />
      ) : null}

      {loading && !listQuery.data ? (
        <Panel>
          <LoadingBlock label="正在获取热点事件…" />
        </Panel>
      ) : pageList.length === 0 ? (
        <Panel>
          <EmptyBlock title="暂无热点事件" hint="可尝试放宽行业或地域筛选" />
        </Panel>
      ) : (
        <div
          className={`hotspot-grid${loading ? " is-loading" : ""}`}
          aria-busy={loading}
        >
          {pageList.map((item) => (
            <HotspotCard key={item.eventId} item={item} onOpen={openEvent} />
          ))}
        </div>
      )}

      {listQuery.data ? (
        <Panel className="pagination-panel">
          <Pagination
            page={filters.pageNum}
            pageSize={HOTSPOT_PAGE_SIZE}
            total={listQuery.data.total}
            onChange={(pageNum) => setFilters((prev) => ({ ...prev, pageNum }))}
          />
        </Panel>
      ) : null}

      <HotspotDetailDrawer
        open={Boolean(eventId)}
        detail={detail}
        trends={trends}
        loading={detailQuery.loading}
        error={drawerQueryError}
        onClose={closeEvent}
        onRetry={drawerQueryError ? handleDrawerRetry : undefined}
      />
    </div>
  );
}
