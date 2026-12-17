import {
  AlertTriangle,
  ArrowUpDown,
  ListFilter,
  Loader2,
  Search,
  ShieldCheck,
} from "lucide-react";
import type { FormEvent } from "react";
import { Panel, SelectMenu, type SelectOption } from "@/components/ui";
import { getTodayDateValue } from "../model/constants";
import { hasActiveNewsFilters } from "../model/news.utils";
import type { NewsFilters } from "../model/types";

const STATUS_OPTIONS: SelectOption[] = [
  { value: "", label: "全部状态" },
  { value: "0", label: "待用" },
  { value: "1", label: "已转选题" },
  { value: "2", label: "已忽略" },
];

const CREDIBILITY_OPTIONS: SelectOption[] = [
  { value: "", label: "全部可信度" },
  { value: "high", label: "高可信" },
  { value: "medium", label: "中可信" },
  { value: "low", label: "低可信" },
];

const DOUBT_OPTIONS: SelectOption[] = [
  { value: "", label: "疑点不限" },
  { value: "true", label: "有疑点" },
  { value: "false", label: "无疑点" },
];

const SORT_OPTIONS: SelectOption[] = [
  { value: "aiScore:desc", label: "高分优先" },
  { value: "aiScore:asc", label: "低分优先" },
  { value: "publishTime:desc", label: "最新发布" },
  { value: "publishTime:asc", label: "最早发布" },
];

interface NewsFilterPanelProps {
  filters: NewsFilters;
  keywordDraft: string;
  sourceLabel: string;
  categoryLabel: string;
  loading: boolean;
  onKeywordDraftChange: (value: string) => void;
  onSubmitSearch: (event: FormEvent<HTMLFormElement>) => void;
  onPatchFilter: (patch: Partial<NewsFilters>) => void;
  onResetFilters: () => void;
}

export function NewsFilterPanel({
  filters,
  keywordDraft,
  sourceLabel,
  categoryLabel,
  loading,
  onKeywordDraftChange,
  onSubmitSearch,
  onPatchFilter,
  onResetFilters,
}: NewsFilterPanelProps) {
  const today = getTodayDateValue();
  const hasActiveFilters = hasActiveNewsFilters(filters);
  const showReset = hasActiveFilters || keywordDraft.trim() !== "";
  const sortValue = `${filters.orderBy}:${filters.orderDirection}`;

  return (
    <Panel className="filter-panel">
      <form className="filter-bar" onSubmit={onSubmitSearch}>
        <div className="search-input">
          <Search size={16} />
          <input
            value={keywordDraft}
            onChange={(event) => onKeywordDraftChange(event.target.value)}
            placeholder="搜索资讯标题"
            enterKeyHint="search"
            aria-label="搜索标题关键词"
          />
        </div>
        <input
          type="date"
          className="date-input"
          value={filters.publishDate}
          max={today}
          onChange={(event) =>
            onPatchFilter({ publishDate: event.target.value })
          }
          aria-label="发布日期"
          title="发布日期，默认为今天"
        />
        <button
          type="button"
          className="btn btn-ghost btn-small"
          onClick={() =>
            onPatchFilter({ publishDate: filters.publishDate ? "" : today })
          }
        >
          {filters.publishDate ? "全部日期" : "今天"}
        </button>
        <SelectMenu
          value={filters.status}
          options={STATUS_OPTIONS}
          onChange={(value) => onPatchFilter({ status: value })}
          ariaLabel="处理状态"
          icon={<ListFilter size={15} />}
          active={filters.status !== ""}
        />
        <SelectMenu
          value={filters.credibilityLevel}
          options={CREDIBILITY_OPTIONS}
          onChange={(value) => onPatchFilter({ credibilityLevel: value })}
          ariaLabel="可信度"
          icon={<ShieldCheck size={15} />}
          active={filters.credibilityLevel !== ""}
        />
        <SelectMenu
          value={filters.hasDoubt}
          options={DOUBT_OPTIONS}
          onChange={(value) => onPatchFilter({ hasDoubt: value })}
          ariaLabel="存疑点"
          icon={<AlertTriangle size={15} />}
          active={filters.hasDoubt !== ""}
        />
        <SelectMenu
          value={sortValue}
          options={SORT_OPTIONS}
          onChange={(value) => {
            const [orderBy, orderDirection] = value.split(":");
            onPatchFilter({ orderBy, orderDirection });
          }}
          ariaLabel="排序"
          icon={<ArrowUpDown size={15} />}
          active={sortValue !== "aiScore:desc"}
        />
        <button type="submit" className="btn btn-primary" aria-busy={loading}>
          {loading ? (
            <Loader2 size={14} className="spin" aria-hidden="true" />
          ) : null}{" "}
          筛选
        </button>
      </form>

      {showReset ? (
        <div className="active-filters">
          {filters.sourceName ? (
            <span className="filter-tag">
              信源：{sourceLabel}
              <button
                type="button"
                aria-label="清除信源筛选"
                onClick={() => onPatchFilter({ sourceName: "" })}
              >
                ×
              </button>
            </span>
          ) : null}
          {filters.category ? (
            <span className="filter-tag">
              分类：{categoryLabel}
              <button
                type="button"
                aria-label="清除分类筛选"
                onClick={() => onPatchFilter({ category: "" })}
              >
                ×
              </button>
            </span>
          ) : null}
          {filters.publishDate && filters.publishDate !== today ? (
            <span className="filter-tag">
              日期：{filters.publishDate}
              <button
                type="button"
                aria-label="恢复为今天"
                onClick={() => onPatchFilter({ publishDate: today })}
              >
                ×
              </button>
            </span>
          ) : null}
          <button type="button" className="text-btn" onClick={onResetFilters}>
            清空全部筛选
          </button>
        </div>
      ) : null}
    </Panel>
  );
}
