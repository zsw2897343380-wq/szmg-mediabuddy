import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  Flame,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { apiGet, apiPost, errorMessage } from "../api";
import type {
  NewsItem,
  NewsListResponse,
  NewsSourcesData,
  R,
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
  formatNumber,
  parseJsonArray,
} from "../ui";

interface NewsFilters {
  keyword: string;
  status: string;
  credibilityLevel: string;
  hasDoubt: string;
  sourceName: string;
  category: string;
  aiScoreMin: string;
  orderBy: string;
  orderDirection: string;
  pageNum: number;
}

const INITIAL_FILTERS: NewsFilters = {
  keyword: "",
  status: "",
  credibilityLevel: "",
  hasDoubt: "",
  sourceName: "",
  category: "",
  aiScoreMin: "",
  orderBy: "aiScore",
  orderDirection: "desc",
  pageNum: 1,
};

const PAGE_SIZE = 12;

function newsStatus(status: number | undefined): { label: string; tone: "neutral" | "green" | "red" } {
  if (status === 1) return { label: "已转选题", tone: "green" };
  if (status === 2) return { label: "已忽略", tone: "red" };
  return { label: "待用", tone: "neutral" };
}

function credibilityLabel(level: string | undefined): string {
  if (level === "high") return "高可信";
  if (level === "medium") return "中可信";
  if (level === "low") return "低可信";
  return "未评级";
}

function credibilityTone(level: string | undefined): "green" | "amber" | "red" | "neutral" {
  if (level === "high") return "green";
  if (level === "medium") return "amber";
  if (level === "low") return "red";
  return "neutral";
}

export default function NewsPage() {
  const [filters, setFilters] = useState<NewsFilters>(INITIAL_FILTERS);
  const [keywordDraft, setKeywordDraft] = useState("");
  const [data, setData] = useState<NewsListResponse | null>(null);
  const [sources, setSources] = useState<NewsSourcesData | null>(null);
  const [sourceKeyword, setSourceKeyword] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<NewsItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [convertOpen, setConvertOpen] = useState(false);
  const requestSeq = useRef(0);
  const navigate = useNavigate();
  const { newsId } = useParams();

  const loadList = useCallback(async () => {
    const requestId = ++requestSeq.current;
    setLoading(true);
    setError("");
    try {
      const result = await apiGet<NewsListResponse>("/news/list", {
        pageNum: filters.pageNum,
        pageSize: PAGE_SIZE,
        keyword: filters.keyword,
        status: filters.status,
        credibilityLevel: filters.credibilityLevel,
        hasDoubt:
          filters.hasDoubt === "" ? "" : filters.hasDoubt === "true" ? "true" : "false",
        sourceName: filters.sourceName,
        category: filters.category,
        aiScoreMin: filters.aiScoreMin,
        orderBy: filters.orderBy,
        orderDirection: filters.orderDirection,
      });
      if (requestId !== requestSeq.current) return;
      setData(result);
    } catch (err) {
      if (requestId !== requestSeq.current) return;
      setError(errorMessage(err));
    } finally {
      if (requestId === requestSeq.current) setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    let active = true;
    apiGet<R<NewsSourcesData>>("/news/sources")
      .then((result) => {
        if (active) setSources(result.data);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!newsId) {
      setSelected(null);
      setConvertOpen(false);
      return;
    }
    setDetailLoading(true);
    setNotice("");
    apiGet<R<NewsItem>>(`/news/${newsId}`)
      .then((result) => {
        if (active) setSelected(result.data);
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
  }, [newsId]);

  const openDetail = (item: NewsItem) => {
    setSelected(item);
    setNotice("");
    navigate(`/news/${item.id}`);
  };

  const closeDetail = () => navigate("/news");

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    setFilters((prev) => ({ ...prev, keyword: keywordDraft.trim(), pageNum: 1 }));
  };

  const patchFilter = (patch: Partial<NewsFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch, pageNum: patch.pageNum ?? 1 }));
  };

  const handleIgnore = async () => {
    if (!selected) return;
    setActionBusy(true);
    setError("");
    try {
      await apiPost<R<null>>(`/news/${selected.id}/ignore`);
      setSelected({ ...selected, status: 2 });
      setNotice("已忽略该条资讯，可在「已忽略」筛选中回看。");
      void loadList();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setActionBusy(false);
    }
  };

  const filteredSources = useMemo(() => {
    const list = sources?.list ?? [];
    const term = sourceKeyword.trim().toLowerCase();
    if (!term) return list.slice(0, 18);
    return list
      .filter(
        (item) =>
          item.name.toLowerCase().includes(term) ||
          item.sourceName.toLowerCase().includes(term),
      )
      .slice(0, 18);
  }, [sources, sourceKeyword]);

  const list = data?.rows ?? [];
  const pendingCount = list.filter((item) => item.status === 0).length;
  const recommendedCount = list.filter((item) => item.isRecommended).length;

  return (
    <div className="page-stack">
      <div className="page-hero">
        <div>
          <span className="eyebrow">MODULE 01 · NEWS COLLECTION</span>
          <h1>资讯汇集</h1>
          <p>从 80+ 信源中筛出高价值线索，查看 AI 评分、存疑点与推荐角度，一键转为选题。</p>
        </div>
        <div className="hero-actions">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void loadList()}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? "spin" : ""} />
            刷新
          </button>
        </div>
      </div>

      <div className="stat-grid">
        <StatCard
          label="资讯总量"
          value={formatNumber(data?.total)}
          hint="当前筛选条件下"
          accent
        />
        <StatCard label="本页待用" value={pendingCount} hint={`共 ${list.length} 条`} />
        <StatCard label="本页推荐" value={recommendedCount} hint="AI 标记推荐角标" />
        <StatCard
          label="已配置信源"
          value={sources?.sourceTotalCount ?? "—"}
          hint={`${sources?.categories?.length ?? 0} 个分类`}
        />
      </div>

      <Panel className="filter-panel">
        <form className="filter-bar" onSubmit={submitSearch}>
          <div className="search-input">
            <Search size={16} />
            <input
              value={keywordDraft}
              onChange={(event) => setKeywordDraft(event.target.value)}
              placeholder="搜索标题关键词，例如：AI、文博会、制造业…"
            />
          </div>
          <select
            value={filters.status}
            onChange={(event) => patchFilter({ status: event.target.value })}
            aria-label="处理状态"
          >
            <option value="">全部状态</option>
            <option value="0">待用</option>
            <option value="1">已转选题</option>
            <option value="2">已忽略</option>
          </select>
          <select
            value={filters.credibilityLevel}
            onChange={(event) =>
              patchFilter({ credibilityLevel: event.target.value })
            }
            aria-label="可信度"
          >
            <option value="">全部可信度</option>
            <option value="high">高可信</option>
            <option value="medium">中可信</option>
            <option value="low">低可信</option>
          </select>
          <select
            value={filters.hasDoubt}
            onChange={(event) => patchFilter({ hasDoubt: event.target.value })}
            aria-label="存疑点"
          >
            <option value="">存疑不限</option>
            <option value="true">仅看有存疑</option>
            <option value="false">仅看无疑点</option>
          </select>
          <select
            value={`${filters.orderBy}:${filters.orderDirection}`}
            onChange={(event) => {
              const [orderBy, orderDirection] = event.target.value.split(":");
              patchFilter({ orderBy, orderDirection });
            }}
            aria-label="排序"
          >
            <option value="aiScore:desc">AI 分 高→低</option>
            <option value="aiScore:asc">AI 分 低→高</option>
            <option value="publishTime:desc">发布时间 新→旧</option>
            <option value="publishTime:asc">发布时间 旧→新</option>
          </select>
          <button type="submit" className="btn btn-primary">
            筛选
          </button>
          {loading ? (
            <span className="updating-pill">
              <Loader2 size={13} className="spin" /> 更新中…
            </span>
          ) : null}
        </form>
        {(filters.sourceName || filters.category || filters.aiScoreMin) && (
          <div className="active-filters">
            {filters.sourceName ? (
              <span className="filter-tag">
                信源：{filters.sourceName}
                <button
                  type="button"
                  onClick={() => patchFilter({ sourceName: "" })}
                >
                  ×
                </button>
              </span>
            ) : null}
            {filters.category ? (
              <span className="filter-tag">
                分类：{filters.category}
                <button
                  type="button"
                  onClick={() => patchFilter({ category: "" })}
                >
                  ×
                </button>
              </span>
            ) : null}
            <button
              type="button"
              className="text-btn"
              onClick={() => setFilters({ ...INITIAL_FILTERS })}
            >
              清空全部筛选
            </button>
          </div>
        )}
      </Panel>


      <div className="news-layout">
        <Panel className="source-panel">
          <SectionTitle title="信源导航" subtitle="按分类或信源收窄范围" />
          <div className="chip-row">
            <button
              type="button"
              className={`chip${filters.category === "" && filters.sourceName === "" ? " chip-active" : ""}`}
              onClick={() => patchFilter({ category: "", sourceName: "" })}
            >
              全部
            </button>
            {(sources?.categories ?? []).map((category) => (
              <button
                key={category.code}
                type="button"
                className={`chip${filters.category === category.code ? " chip-active" : ""}`}
                onClick={() =>
                  patchFilter({ category: category.code, sourceName: "" })
                }
              >
                {category.name}
                <em>{category.count}</em>
              </button>
            ))}
          </div>
          <div className="source-search">
            <Search size={14} />
            <input
              value={sourceKeyword}
              onChange={(event) => setSourceKeyword(event.target.value)}
              placeholder="搜索信源名称"
            />
          </div>
          <div className="source-list">
            {filteredSources.map((source) => (
              <button
                key={source.sourceName}
                type="button"
                className={`source-item${filters.sourceName === source.sourceName ? " source-active" : ""}`}
                onClick={() =>
                  patchFilter({
                    sourceName:
                      filters.sourceName === source.sourceName
                        ? ""
                        : source.sourceName,
                  })
                }
              >
                <span className="source-name">{source.name}</span>
                <span className="source-meta">
                  {source.region || source.categoryName || "信源"}
                </span>
                <span className="source-count">{formatNumber(source.count)}</span>
              </button>
            ))}
            {filteredSources.length === 0 ? (
              <p className="muted-note">没有匹配的信源</p>
            ) : null}
          </div>
        </Panel>

        <div className="stack-16">
          {error ? <ErrorBanner message={error} onRetry={() => void loadList()} /> : null}

          {loading && !data ? (
            <Panel>
              <LoadingBlock label="正在拉取资讯列表…" />
            </Panel>
          ) : list.length === 0 ? (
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
              {list.map((item) => {
                const status = newsStatus(item.status);
                const tags =
                  item.aiTagList ??
                  parseJsonArray<string>(item.aiTag, []);
                return (
                  <article
                    key={item.id}
                    className={`news-card${selected?.id === item.id ? " news-card-active" : ""}`}
                    onClick={() => openDetail(item)}
                  >
                    <div className="news-cover">
                      {item.coverImageUrl ? (
                        <img
                          src={item.coverImageUrl}
                          alt=""
                          loading="lazy"
                          onError={(event) => {
                            event.currentTarget.style.display = "none";
                          }}
                        />
                      ) : (
                        <ImageIcon size={28} />
                      )}
                      <div className="news-cover-badges">
                        <Badge tone="accent">
                          分值 {item.totalScore?.toFixed(1) ?? "—"}
                        </Badge>
                        {item.isRecommended ? (
                          <Badge tone="amber">推荐</Badge>
                        ) : null}
                      </div>
                    </div>
                    <div className="news-body">
                      <div className="news-meta">
                        <span className="source-pill">
                          {item.canonicalSourceName || item.sourceName || "未知信源"}
                        </span>
                        <span>{item.publishTime?.slice(0, 16) || "时间未知"}</span>
                        <span>{item.category || "未分类"}</span>
                      </div>
                      <h3>{item.title || "未命名资讯"}</h3>
                      <p className="news-excerpt">
                        {item.contentText || "暂无正文摘要"}
                      </p>
                      <div className="news-tags">
                        <Badge tone={status.tone}>{status.label}</Badge>
                        <Badge tone={credibilityTone(item.credibilityLevel)}>
                          {credibilityLabel(item.credibilityLevel)}
                        </Badge>
                        {item.doubtCount ? (
                          <Badge tone="red">
                            <ShieldAlert size={11} /> 存疑 {item.doubtCount}
                          </Badge>
                        ) : null}
                        {tags.slice(0, 2).map((tag) => (
                          <span key={tag} className="tag-muted">
                            #{tag}
                          </span>
                        ))}
                      </div>
                      {item.aiRecommendAngleSummary ? (
                        <div className="angle-line">
                          <Sparkles size={13} />
                          <span>{item.aiRecommendAngleSummary}</span>
                        </div>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className="card-arrow"
                      aria-label="查看详情"
                      onClick={(event) => {
                        event.stopPropagation();
                        openDetail(item);
                      }}
                    >
                      <ArrowUpRight size={16} />
                    </button>
                  </article>
                );
              })}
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
        </div>
      </div>

      <Drawer
        open={Boolean(newsId)}
        onClose={closeDetail}
        eyebrow="NEWS DETAIL"
        title={selected?.title || (detailLoading ? "加载中…" : "资讯详情")}
        wide
      >
        {detailLoading && !selected ? (
          <LoadingBlock />
        ) : selected ? (
          <div className="detail-stack">
            {notice ? (
              <div className="success-banner">
                <CheckCircle2 size={16} />
                <span>{notice}</span>
              </div>
            ) : null}
            <div className="detail-hero">
              {selected.coverImageUrl ? (
                <img src={selected.coverImageUrl} alt="" />
              ) : null}
              <div className="detail-hero-copy">
                <div className="news-tags">
                  <Badge tone={newsStatus(selected.status).tone}>
                    {newsStatus(selected.status).label}
                  </Badge>
                  <Badge tone={credibilityTone(selected.credibilityLevel)}>
                    {credibilityLabel(selected.credibilityLevel)}
                  </Badge>
                  <Badge tone="accent">
                    <Flame size={11} /> AI 综合分{" "}
                    {selected.totalScore?.toFixed(1) ?? "—"}
                  </Badge>
                </div>
                <div className="detail-meta">
                  <span>{selected.canonicalSourceName || selected.sourceName}</span>
                  <span>{selected.publishTime}</span>
                  <span>{selected.category}</span>
                  {selected.author ? <span>作者：{selected.author}</span> : null}
                </div>
                {selected.sourceUrl ? (
                  <a
                    className="inline-link"
                    href={selected.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    查看原文 <ExternalLink size={13} />
                  </a>
                ) : null}
              </div>
            </div>

            {selected.aiRecommendAngleSummary ? (
              <div className="callout">
                <Sparkles size={15} />
                <div>
                  <strong>推荐报道角度</strong>
                  <p>{selected.aiRecommendAngleSummary}</p>
                </div>
              </div>
            ) : null}

            <div className="detail-grid">
              <div>
                <h4 className="detail-label">AI 五维评分</h4>
                <div className="score-bars">
                  {Object.entries(selected.scoresDto ?? {}).map(([key, value]) => (
                    <div key={key} className="score-row">
                      <span>
                        {
                          {
                            timeliness: "时效性",
                            importance: "重要性",
                            prominence: "显著性",
                            proximity: "贴近性",
                            unusualness: "新奇性",
                          }[key] ?? key
                        }
                      </span>
                      <div className="score-track">
                        <div
                          className="score-fill"
                          style={{ width: `${Math.min(100, value * 10)}%` }}
                        />
                      </div>
                      <b>{value}</b>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <h4 className="detail-label">AI 标签</h4>
                <div className="tag-cloud">
                  {(selected.aiTagList ?? parseJsonArray<string>(selected.aiTag, [])).map(
                    (tag) => (
                      <span key={tag} className="tag-muted">
                        #{tag}
                      </span>
                    ),
                  )}
                </div>
                <h4 className="detail-label">存疑点</h4>
                {selected.doubtsList?.length ? (
                  <ul className="doubt-list">
                    {selected.doubtsList.map((doubt, index) => (
                      <li key={index}>
                        <strong>{doubt.text}</strong>
                        <span>{doubt.reason}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted-note">暂无存疑点</p>
                )}
              </div>
            </div>

            <div>
              <h4 className="detail-label">正文内容</h4>
              <p className="article-text">
                {selected.contentText || "暂无正文，请查看原文链接。"}
              </p>
            </div>

            {selected.topicId ? (
              <div className="info-banner">
                <span>关联选题 ID：{selected.topicId}</span>
              </div>
            ) : null}

            {convertOpen ? (
              <form
                className="convert-form"
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (!selected) return;
                  const form = new FormData(event.currentTarget);
                  const payload: Record<string, unknown> = {};
                  form.forEach((value, key) => {
                    const text = String(value).trim();
                    if (!text) return;
                    payload[key] =
                      key === "targetDuration" ? Number(text) : text;
                  });
                  setActionBusy(true);
                  setError("");
                  try {
                    const result = await apiPost<R<string>>(
                      `/news/${selected.id}/convert`,
                      Object.keys(payload).length ? payload : null,
                    );
                    const topicId = String(result.data ?? "");
                    setSelected({ ...selected, status: 1, topicId });
                    setConvertOpen(false);
                    setNotice(`转选题成功，新选题 ID：${topicId || "已创建"}`);
                    void loadList();
                  } catch (err) {
                    setError(errorMessage(err));
                  } finally {
                    setActionBusy(false);
                  }
                }}
              >
                <SectionTitle
                  title="转选题"
                  subtitle="留空的字段将使用资讯默认值"
                />
                <div className="form-grid two">
                  <Field label="选题标题">
                    <input name="title" placeholder={selected.title} />
                  </Field>
                  <Field label="目标时长（秒）">
                    <input name="targetDuration" type="number" min="0" placeholder="例如 180" />
                  </Field>
                  <Field label="播出档期">
                    <input name="broadcastSlot" placeholder="例如 晚间新闻" />
                  </Field>
                  <Field label="报道角度">
                    <input
                      name="reportAngle"
                      placeholder={selected.aiRecommendAngleSummary || "输入报道角度"}
                    />
                  </Field>
                </div>
                <Field label="采访建议">
                  <textarea name="interviewSuggestion" rows={2} placeholder="可选" />
                </Field>
                <div className="inline-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={actionBusy}
                  >
                    <Send size={15} /> 确认转选题
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setConvertOpen(false)}
                  >
                    取消
                  </button>
                </div>
              </form>
            ) : null}

            <div className="drawer-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={actionBusy || selected.status === 1}
                onClick={() => setConvertOpen(true)}
              >
                <Send size={15} /> {selected.status === 1 ? "已转选题" : "转为选题"}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={actionBusy || selected.status === 2}
                onClick={() => void handleIgnore()}
              >
                <EyeOff size={15} /> {selected.status === 2 ? "已忽略" : "忽略资讯"}
              </button>
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
