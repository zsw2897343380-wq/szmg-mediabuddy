export interface OptionItem {
  value: string;
  label: string;
  children?: OptionItem[];
}

export interface HotspotCategories {
  industries: OptionItem[];
  verticals: OptionItem[];
}

export interface HotspotCard {
  eventId: string;
  title?: string;
  category?: string;
  eventLevel?: string;
  prov?: string;
  city?: string;
  eventTime?: string;
  heat?: number;
  heatChange?: number;
  readCount?: number;
  articleNum?: number;
  videoNum?: number;
  url?: string;
  description?: string;
}

export interface HotspotPageData {
  total: number;
  list: HotspotCard[];
}

export interface TickerItem {
  rank: number;
  text: string;
  heatChange?: number;
  changedAt?: string;
  eventId?: string;
}

export interface TickerData {
  updatedAt?: string;
  items: TickerItem[];
}

export interface TrendPoint {
  time?: string;
  value?: number;
}

export interface HotspotRelatedArticle {
  type?: string;
  title?: string;
  source?: string;
  url?: string;
  time?: string;
  heat?: number;
}

export interface HotspotDetail {
  eventId: string;
  title?: string;
  category?: string;
  eventLevel?: string;
  prov?: string;
  city?: string;
  discoveredAt?: string;
  heat?: number;
  heatChange?: number;
  readCount?: number;
  articleNum?: number;
  videoNum?: number;
  url?: string;
  summary?: string;
  timeline?: unknown[];
  heatTrend?: TrendPoint[];
  relatedArticles?: HotspotRelatedArticle[];
  relatedArticleTotal?: number;
}

export type HotspotMode = "search" | "forecast";

export interface HotspotFilters {
  keyword: string;
  industry: string;
  subCategory: string;
  verticalCate: string;
  prov: string;
  city: string;
  forecastType: string;
  timeWindow: string;
  sortType: string;
  pageNum: number;
}
