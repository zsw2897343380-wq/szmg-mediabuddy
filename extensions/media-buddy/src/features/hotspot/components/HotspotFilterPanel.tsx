import {
  ArrowUpDown,
  Building2,
  Clock3,
  Layers,
  LayoutGrid,
  MapPin,
  Search,
  TrendingUp,
} from "lucide-react";
import { useMemo, type FormEvent } from "react";
import { Panel, SelectMenu, type SelectOption } from "@/components/ui";
import { provinces, citiesFor } from "../model/regions";
import type {
  HotspotCategories,
  HotspotFilters,
  HotspotMode,
} from "../model/types";

const FORECAST_TYPE_OPTIONS: SelectOption[] = [
  { value: "", label: "全部预测类型" },
  { value: "rising", label: "上升" },
  { value: "potential", label: "潜力" },
  { value: "breaking", label: "突发" },
];

const TIME_WINDOW_OPTIONS: SelectOption[] = [
  { value: "", label: "全部时间窗" },
  { value: "24h", label: "24 小时" },
  { value: "7d", label: "7 天" },
  { value: "30d", label: "30 天" },
];

const SORT_OPTIONS: SelectOption[] = [
  { value: "", label: "默认排序" },
  { value: "heat", label: "按热度" },
  { value: "heatChange", label: "按热度变化" },
  { value: "readCount", label: "按阅读量" },
];

const PROVINCE_OPTIONS: SelectOption[] = [
  { value: "", label: "全部省份" },
  ...provinces.map((name) => ({ value: name, label: name })),
];

interface HotspotFilterPanelProps {
  id?: string;
  mode: HotspotMode;
  categories: HotspotCategories | null;
  filters: HotspotFilters;
  keywordDraft: string;
  onModeChange: (mode: HotspotMode) => void;
  onKeywordDraftChange: (value: string) => void;
  onSubmitSearch: (event: FormEvent<HTMLFormElement>) => void;
  onReset: () => void;
  onPatchFilter: (patch: Partial<HotspotFilters>) => void;
}

export function HotspotFilterPanel({
  id,
  mode,
  categories,
  filters,
  keywordDraft,
  onModeChange,
  onKeywordDraftChange,
  onSubmitSearch,
  onPatchFilter,
  onReset,
}: HotspotFilterPanelProps) {
  const cities = useMemo(() => citiesFor(filters.prov), [filters.prov]);
  const selectedIndustry = useMemo(
    () =>
      categories?.industries.find((item) => item.value === filters.industry),
    [categories, filters.industry],
  );
  const industryOptions = useMemo<SelectOption[]>(
    () => [
      { value: "", label: "全部行业" },
      ...(categories?.industries ?? []).map((item) => ({
        value: item.value,
        label: item.label,
      })),
    ],
    [categories],
  );
  const subCategoryOptions = useMemo<SelectOption[]>(
    () => [
      {
        value: "",
        label: !filters.industry
          ? "先选行业"
          : selectedIndustry?.children?.length
            ? "全部子类"
            : "暂无子类",
      },
      ...(selectedIndustry?.children ?? []).map((item) => ({
        value: item.value,
        label: item.label,
      })),
    ],
    [filters.industry, selectedIndustry],
  );
  const verticalOptions = useMemo<SelectOption[]>(
    () => [
      { value: "", label: "全部垂域" },
      ...(categories?.verticals ?? []).map((item) => ({
        value: item.value,
        label: item.label,
      })),
    ],
    [categories],
  );
  const cityOptions = useMemo<SelectOption[]>(
    () => [
      { value: "", label: filters.prov ? "全部城市" : "先选省份" },
      ...cities.map((name) => ({ value: name, label: name })),
    ],
    [cities, filters.prov],
  );

  return (
    <Panel id={id} className="filter-panel">
      <div className="mode-tabs" role="tablist" aria-label="热点助手模式">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "search"}
          className={mode === "search" ? "active" : ""}
          onClick={() => onModeChange("search")}
        >
          <Search size={15} /> 热点搜索
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "forecast"}
          className={mode === "forecast" ? "active" : ""}
          onClick={() => onModeChange("forecast")}
        >
          <TrendingUp size={15} /> 热点预测
        </button>
      </div>

      <form className="filter-bar wrap" onSubmit={onSubmitSearch}>
        {mode === "search" ? (
          <div className="search-input grow">
            <Search size={16} />
            <input
              value={keywordDraft}
              onChange={(event) => onKeywordDraftChange(event.target.value)}
              placeholder="搜索热点事件关键词"
              aria-label="搜索热点事件关键词"
              enterKeyHint="search"
            />
          </div>
        ) : (
          <>
            <SelectMenu
              value={filters.forecastType}
              options={FORECAST_TYPE_OPTIONS}
              onChange={(value) => onPatchFilter({ forecastType: value })}
              ariaLabel="预测类型"
              icon={<TrendingUp size={15} />}
              active={filters.forecastType !== ""}
            />
            <SelectMenu
              value={filters.timeWindow}
              options={TIME_WINDOW_OPTIONS}
              onChange={(value) => onPatchFilter({ timeWindow: value })}
              ariaLabel="时间窗"
              icon={<Clock3 size={15} />}
              active={filters.timeWindow !== ""}
            />
          </>
        )}
        <SelectMenu
          value={filters.industry}
          options={industryOptions}
          onChange={(value) =>
            onPatchFilter({ industry: value, subCategory: "" })
          }
          ariaLabel="行业"
          icon={<Building2 size={15} />}
          active={filters.industry !== ""}
        />
        <SelectMenu
          value={filters.subCategory}
          options={subCategoryOptions}
          onChange={(value) => onPatchFilter({ subCategory: value })}
          ariaLabel="二级分类"
          icon={<Layers size={15} />}
          disabled={!selectedIndustry?.children?.length}
          active={filters.subCategory !== ""}
        />
        <SelectMenu
          value={filters.verticalCate}
          options={verticalOptions}
          onChange={(value) => onPatchFilter({ verticalCate: value })}
          ariaLabel="垂域"
          icon={<LayoutGrid size={15} />}
          active={filters.verticalCate !== ""}
        />
        <SelectMenu
          value={filters.prov}
          options={PROVINCE_OPTIONS}
          onChange={(value) => onPatchFilter({ prov: value, city: "" })}
          ariaLabel="省份"
          icon={<MapPin size={15} />}
          title={filters.prov || "全部省份"}
          active={filters.prov !== ""}
        />
        <SelectMenu
          value={filters.city}
          options={cityOptions}
          onChange={(value) => onPatchFilter({ city: value })}
          ariaLabel="城市"
          icon={<Building2 size={15} />}
          disabled={!filters.prov}
          title={filters.city || (filters.prov ? "全部城市" : "请先选择省份")}
          active={filters.city !== ""}
        />
        <SelectMenu
          value={filters.sortType}
          options={SORT_OPTIONS}
          onChange={(value) => onPatchFilter({ sortType: value })}
          ariaLabel="排序"
          icon={<ArrowUpDown size={15} />}
          active={filters.sortType !== ""}
        />
        {mode === "search" && (
          <button type="submit" className="btn btn-ghost">
            查询
          </button>
        )}
        <button type="button" className="text-btn" onClick={onReset}>
          重置
        </button>
      </form>
    </Panel>
  );
}
