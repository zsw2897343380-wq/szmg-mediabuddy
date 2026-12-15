import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowDownRight,
  ArrowUpRight,
  Clock3,
  ExternalLink,
  Flame,
  Newspaper,
  RefreshCw,
  Search,
  TrendingUp,
  Video,
} from "lucide-react";
import { apiGet, errorMessage } from "../api";
import type {
  HotspotCard,
  HotspotCategories,
  HotspotDetail,
  HotspotPage as HotspotPageData,
  R,
  TickerData,
  TrendPoint,
} from "../types";
import {
  Badge,
  Drawer,
  EmptyBlock,
  ErrorBanner,
  LoadingBlock,
  Pagination,
  Panel,
  SectionTitle,
  StatCard,
  formatNumber,
} from "../ui";

type Mode = "search" | "forecast";

const PAGE_SIZE = 9;

function levelTone(level: string | undefined): "red" | "amber" | "blue" | "neutral" {
  if (level === "S+" || level === "S") return "red";
  if (level === "A") return "amber";
  if (level === "B") return "blue";
  return "neutral";
}

function TrendChart({ points }: { points: TrendPoint[] }) {
  const clean = points.filter((point) => typeof point.value === "number");
  if (clean.length < 2) {
    return <div className="chart-empty">暂无足够趋势数据</div>;
  }
  const width = 640;
  const height = 180;
  const pad = 18;
  const values = clean.map((point) => point.value ?? 0);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const coords = clean.map((point, index) => {
    const x = pad + (index / (clean.length - 1)) * (width - pad * 2);
    const y = height - pad - (((point.value ?? 0) - min) / span) * (height - pad * 2);
    return { x, y };
  });
  const polyline = coords.map((point) => `${point.x},${point.y}`).join(" ");
  const area = `${pad},${height - pad} ${polyline} ${width - pad},${height - pad}`;
  const first = clean[0]?.time?.slice(5, 16) ?? "";
  const last = clean[clean.length - 1]?.time?.slice(5, 16) ?? "";

  return (
    <div className="trend-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="热度趋势">
        <defs>
          <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e4573d" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#e4573d" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} className="chart-axis" />
        <polygon points={area} fill="url(#trendFill)" />
        <polyline points={polyline} className="chart-line" />
        {coords.map((point, index) => (
          <circle key={index} cx={point.x} cy={point.y} r="3" className="chart-dot" />
        ))}
      </svg>
      <div className="chart-labels">
        <span>{first}</span>
        <span>
          区间 {formatNumber(min)} – {formatNumber(max)}
        </span>
        <span>{last}</span>
      </div>
    </div>
  );
}

export default function HotspotPage() {
  const [mode, setMode] = useState<Mode>("search");
  const [categories, setCategories] = useState<HotspotCategories | null>(null);
  const [ticker, setTicker] = useState<TickerData | null>(null);
  const [filters, setFilters] = useState({
    keyword: "",
    industry: "",
    subCategory: "",
    verticalCate: "",
    prov: "",
    city: "",
    forecastType: "",
    timeWindow: "",
    sortType: "",
    pageNum: 1,
  });
  const [keywordDraft, setKeywordDraft] = useState("");
  const [data, setData] = useState<HotspotPageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<HotspotDetail | null>(null);
  const [trends, setTrends] = useState<TrendPoint[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const navigate = useNavigate();
  const { eventId } = useParams();

  const loadTicker = useCallback(async () => {
    try {
      const result = await apiGet<R<TickerData>>("/hotspot/ticker", { limit: 10 });
      setTicker(result.data);
    } catch {
      // Ticker is non-critical; keep the page usable.
    }
  }, []);

  useEffect(() => {
    let active = true;
    apiGet<R<HotspotCategories>>("/hotspot/categories")
      .then((result) => {
        if (active) setCategories(result.data);
      })
      .catch(() => undefined);
    void loadTicker();
    return () => {
      active = false;
    };
  }, [loadTicker]);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const path = mode === "search" ? "/hotspot/search" : "/hotspot/forecast";
      const result = await apiGet<R<HotspotPageData>>(path, {
        pageNum: filters.pageNum,
        pageSize: PAGE_SIZE,
        keyword: mode === "search" ? filters.keyword : "",
        industry: filters.industry,
        subCategory: filters.subCategory,
        verticalCate: filters.verticalCate,
        prov: filters.prov,
        city: filters.city,
        forecastType: mode === "forecast" ? filters.forecastType : "",
        timeWindow: mode === "forecast" ? filters.timeWindow : "",
        sortType: filters.sortType,
      });
      setData(result.data ?? { total: 0, list: [] });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [mode, filters]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    let active = true;
    if (!eventId) {
      setDetail(null);
      setTrends([]);
      return;
    }
    setDetailLoading(true);
    Promise.all([
      apiGet<R<HotspotDetail>>(`/hotspot/events/${eventId}`),
      apiGet<R<TrendPoint[]>>(`/hotspot/events/${eventId}/trends`, {
        range: "近7天",
      }),
    ])
      .then(([detailResult, trendResult]) => {
        if (!active) return;
        setDetail(detailResult.data);
        setTrends(trendResult.data ?? []);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err));
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [eventId]);

  const selectedIndustry = useMemo(
    () => categories?.industries.find((item) => item.value === filters.industry),
    [categories, filters.industry],
  );

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    setFilters((prev) => ({ ...prev, keyword: keywordDraft.trim(), pageNum: 1 }));
  };

  const patch = (next: Partial<typeof filters>) => {
    setFilters((prev) => ({ ...prev, ...next, pageNum: next.pageNum ?? 1 }));
  };

  const list = data?.list ?? [];

  return (
    <div className="page-stack">
      <div className="page-hero">
        <div>
          <span className="eyebrow">MODULE 02 · HOTSPOT ASSISTANT</span>
          <h1>热点助手</h1>
          <p>捕捉全网正在升温的事件，结合行业、地域与时间窗筛选，辅助判断选题价值与走势。</p>
        </div>
        <div className="hero-actions">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              void loadList();
              void loadTicker();
            }}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? "spin" : ""} /> 刷新
          </button>
        </div>
      </div>

      <Panel className="ticker-panel">
        <div className="ticker-head">
          <span className="ticker-title">
            <span className="pulse-dot" /> 今日脉搏
          </span>
          <span className="muted-note">更新于 {ticker?.updatedAt || "—"}</span>
        </div>
        <div className="ticker-track">
          {(ticker?.items ?? []).map((item) => (
            <button
              key={`${item.rank}-${item.eventId}`}
              type="button"
              className="ticker-item"
              onClick={() => item.eventId && navigate(`/hotspot/events/${item.eventId}`)}
            >
              <span className="ticker-rank">{String(item.rank).padStart(2, "0")}</span>
              <span className="ticker-text">{item.text}</span>
              <span
                className={`delta ${(item.heatChange ?? 0) >= 0 ? "up" : "down"}`}
              >
                {(item.heatChange ?? 0) >= 0 ? "+" : ""}
                {item.heatChange ?? 0}
              </span>
            </button>
          ))}
          {ticker && ticker.items.length === 0 ? (
            <span className="muted-note">暂无脉搏数据</span>
          ) : null}
        </div>
      </Panel>

      <div className="stat-grid compact">
        <StatCard label="命中事件" value={formatNumber(data?.total)} accent />
        <StatCard
          label="S 级事件"
          value={list.filter((item) => item.eventLevel === "S+" || item.eventLevel === "S").length}
          hint="当前页"
        />
        <StatCard
          label="平均热度"
          value={
            list.length
              ? formatNumber(
                  Math.round(
                    list.reduce((sum, item) => sum + (item.heat ?? 0), 0) / list.length,
                  ),
                )
              : "—"
          }
        />
        <StatCard label="行业选项" value={categories?.industries.length ?? "—"} hint={`${categories?.verticals.length ?? 0} 个垂域`} />
      </div>

      <Panel className="filter-panel">
        <div className="mode-tabs">
          <button
            type="button"
            className={mode === "search" ? "active" : ""}
            onClick={() => {
              setMode("search");
              patch({ pageNum: 1 });
            }}
          >
            <Search size={15} /> 热点搜索
          </button>
          <button
            type="button"
            className={mode === "forecast" ? "active" : ""}
            onClick={() => {
              setMode("forecast");
              patch({ pageNum: 1 });
            }}
          >
            <TrendingUp size={15} /> 热点预测
          </button>
        </div>
        <form className="filter-bar wrap" onSubmit={submitSearch}>
          {mode === "search" ? (
            <div className="search-input grow">
              <Search size={16} />
              <input
                value={keywordDraft}
                onChange={(event) => setKeywordDraft(event.target.value)}
                placeholder="搜索热点事件关键词"
              />
            </div>
          ) : (
            <>
              <select
                value={filters.forecastType}
                onChange={(event) => patch({ forecastType: event.target.value })}
                aria-label="预测类型"
              >
                <option value="">全部预测类型</option>
                <option value="rising">上升</option>
                <option value="potential">潜力</option>
                <option value="breaking">突发</option>
              </select>
              <select
                value={filters.timeWindow}
                onChange={(event) => patch({ timeWindow: event.target.value })}
                aria-label="时间窗"
              >
                <option value="">全部时间窗</option>
                <option value="24h">24 小时</option>
                <option value="7d">7 天</option>
                <option value="30d">30 天</option>
              </select>
            </>
          )}
          <select
            value={filters.industry}
            onChange={(event) => patch({ industry: event.target.value, subCategory: "" })}
            aria-label="行业"
          >
            <option value="">全部行业</option>
            {(categories?.industries ?? []).map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
          <select
            value={filters.subCategory}
            onChange={(event) => patch({ subCategory: event.target.value })}
            aria-label="二级分类"
            disabled={!selectedIndustry?.children?.length}
          >
            <option value="">全部二级分类</option>
            {(selectedIndustry?.children ?? []).map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
          <select
            value={filters.verticalCate}
            onChange={(event) => patch({ verticalCate: event.target.value })}
            aria-label="垂域"
          >
            <option value="">全部垂域</option>
            {(categories?.verticals ?? []).map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
          <input
            className="compact-input"
            value={filters.prov}
            onChange={(event) => patch({ prov: event.target.value })}
            placeholder="省"
            aria-label="省"
          />
          <input
            className="compact-input"
            value={filters.city}
            onChange={(event) => patch({ city: event.target.value })}
            placeholder="市"
            aria-label="市"
          />
          <select
            value={filters.sortType}
            onChange={(event) => patch({ sortType: event.target.value })}
            aria-label="排序"
          >
            <option value="">默认排序</option>
            <option value="heat">按热度</option>
            <option value="heatChange">按热度变化</option>
            <option value="readCount">按阅读量</option>
          </select>
          <button type="submit" className="btn btn-primary">
            查询
          </button>
        </form>
      </Panel>

      {error ? <ErrorBanner message={error} onRetry={() => void loadList()} /> : null}

      {loading && !data ? (
        <Panel>
          <LoadingBlock label="正在获取热点事件…" />
        </Panel>
      ) : list.length === 0 ? (
        <Panel>
          <EmptyBlock title="暂无热点事件" hint="可尝试放宽行业或地域筛选" />
        </Panel>
      ) : (
        <div className="hotspot-grid">
          {list.map((item) => (
            <HotspotCardView
              key={item.eventId}
              item={item}
              onOpen={() => navigate(`/hotspot/events/${item.eventId}`)}
            />
          ))}
        </div>
      )}

      {data ? (
        <Panel className="pagination-panel">
          <Pagination
            page={filters.pageNum}
            pageSize={PAGE_SIZE}
            total={data.total}
            onChange={(pageNum) => setFilters((prev) => ({ ...prev, pageNum }))}
          />
        </Panel>
      ) : null}

      <Drawer
        open={Boolean(eventId)}
        onClose={() => navigate("/hotspot")}
        eyebrow="HOTSPOT EVENT"
        title={detail?.title || (detailLoading ? "加载中…" : "事件详情")}
        wide
      >
        {detailLoading && !detail ? (
          <LoadingBlock />
        ) : detail ? (
          <div className="detail-stack">
            <div className="detail-meta">
              <Badge tone={levelTone(detail.eventLevel)}>{detail.eventLevel || "—"} 级</Badge>
              <Badge tone="neutral">{detail.category || "未分类"}</Badge>
              {detail.prov || detail.city ? (
                <span>
                  {detail.prov} {detail.city}
                </span>
              ) : null}
              <span>发现于 {detail.discoveredAt || "—"}</span>
            </div>
            {detail.summary ? <p className="article-text">{detail.summary}</p> : null}

            <div className="stat-grid compact">
              <StatCard label="热度" value={formatNumber(detail.heat)} accent />
              <StatCard label="阅读" value={formatNumber(detail.readCount)} />
              <StatCard label="文章" value={formatNumber(detail.articleNum)} />
              <StatCard label="视频" value={formatNumber(detail.videoNum)} />
            </div>

            <div>
              <SectionTitle
                title="热度趋势"
                subtitle="接口返回的近 7 天趋势，优先展示实时趋势点"
              />
              <TrendChart
                points={
                  trends.length
                    ? trends
                    : (detail.heatTrend ?? [])
                }
              />
            </div>

            <div>
              <SectionTitle
                title={`相关报道（${formatNumber(detail.relatedArticleTotal ?? detail.relatedArticles?.length ?? 0)}）`}
                subtitle="按接口返回顺序展示"
              />
              <div className="article-list">
                {(detail.relatedArticles ?? []).slice(0, 15).map((article, index) => (
                  <a
                    key={`${article.title}-${index}`}
                    className="article-row"
                    href={article.url || "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <div>
                      <strong>{article.title || "未命名报道"}</strong>
                      <span>
                        {article.source || "未知来源"} · {article.time || "时间未知"} · 热度{" "}
                        {article.heat ?? "—"}
                      </span>
                    </div>
                    <ExternalLink size={14} />
                  </a>
                ))}
                {!detail.relatedArticles?.length ? (
                  <p className="muted-note">暂无相关报道</p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}

function HotspotCardView({
  item,
  onOpen,
}: {
  item: HotspotCard;
  onOpen: () => void;
}) {
  const positive = (item.heatChange ?? 0) >= 0;
  return (
    <article className="hotspot-card" onClick={onOpen}>
      <div className="hotspot-top">
        <Badge tone={levelTone(item.eventLevel)}>{item.eventLevel || "—"} 级</Badge>
        <span className="hotspot-cat">
          {item.category || "未分类"}
          {item.prov || item.city ? ` · ${item.prov}${item.city ? ` ${item.city}` : ""}` : ""}
        </span>
        <span className="hotspot-time">
          <Clock3 size={12} /> {item.eventTime?.slice(5, 16) || "—"}
        </span>
      </div>
      <h3>{item.title || "未命名事件"}</h3>
      <p className="hotspot-desc">{item.description || "暂无摘要"}</p>
      <div className="hotspot-metrics">
        <div className="heat-block">
          <span className="heat-label">
            <Flame size={13} /> 热度
          </span>
          <strong>{formatNumber(item.heat)}</strong>
          <span className={`delta ${positive ? "up" : "down"}`}>
            {positive ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
            {positive ? "+" : ""}
            {item.heatChange ?? 0}
          </span>
        </div>
        <div className="metric-mini">
          <span>
            <Newspaper size={12} /> {formatNumber(item.articleNum)}
          </span>
          <span>
            <Video size={12} /> {formatNumber(item.videoNum)}
          </span>
          <span>阅读 {formatNumber(item.readCount)}</span>
        </div>
      </div>
    </article>
  );
}
