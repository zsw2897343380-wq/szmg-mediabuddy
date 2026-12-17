import { Search } from "lucide-react";
import { useMemo } from "react";
import { Panel } from "@/components/ui";
import { formatNumber } from "@/shared/utils/format";
import type { NewsFilters, NewsSourcesData } from "../model/types";

interface SourcePanelProps {
  id?: string;
  sources: NewsSourcesData | null;
  filters: NewsFilters;
  sourceKeyword: string;
  onSourceKeywordChange: (value: string) => void;
  onPatchFilter: (patch: Partial<NewsFilters>) => void;
}

export function SourcePanel({
  id,
  sources,
  filters,
  sourceKeyword,
  onSourceKeywordChange,
  onPatchFilter,
}: SourcePanelProps) {
  const filteredSources = useMemo(() => {
    const list = sources?.list ?? [];
    const term = sourceKeyword.trim().toLowerCase();
    if (!term) return list;
    return list.filter((item) => {
      const name = (item.name ?? "").toLowerCase();
      const sourceName = (item.sourceName ?? "").toLowerCase();
      return name.includes(term) || sourceName.includes(term);
    });
  }, [sources, sourceKeyword]);

  return (
    <Panel id={id} className="source-panel">
      <div className="source-options expanded">
        <div className="chip-row">
          <button
            type="button"
            className={`chip${filters.category === "" && filters.sourceName === "" ? " chip-active" : ""}`}
            onClick={() => onPatchFilter({ category: "", sourceName: "" })}
          >
            全部
          </button>
          {(sources?.categories ?? [])
            .filter((category) => category.name !== "全部信源")
            .map((category) => (
              <button
                key={category.code}
                type="button"
                className={`chip${filters.category === category.code ? " chip-active" : ""}`}
                onClick={() =>
                  onPatchFilter({ category: category.code, sourceName: "" })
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
            onChange={(event) => onSourceKeywordChange(event.target.value)}
            placeholder="搜索信源名称"
            aria-label="搜索信源名称"
            enterKeyHint="search"
          />
        </div>
        <div className="source-list">
          {filteredSources.map((source) => (
            <button
              key={source.sourceName}
              type="button"
              className={`source-item${filters.sourceName === source.sourceName ? " source-active" : ""}`}
              onClick={() =>
                onPatchFilter({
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
      </div>
    </Panel>
  );
}
