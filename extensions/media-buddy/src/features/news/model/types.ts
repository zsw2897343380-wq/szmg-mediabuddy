import type { PageResult } from "@/shared/types/api";

export interface NewsDoubt {
  text?: string;
  status?: string;
  reason?: string;
}

export interface NewsItem {
  id: string;
  rawId?: string;
  sourceName?: string;
  canonicalSourceName?: string;
  sourceUrl?: string;
  title?: string;
  contentText?: string;
  coverImageUrl?: string;
  author?: string;
  category?: string;
  publishTime?: string;
  credibility?: number;
  status?: number;
  topicId?: string | null;
  totalScore?: number;
  scores?: string;
  aiTag?: string;
  aiTagList?: string[];
  aiRecommendAngleSummary?: string;
  doubtCount?: number;
  doubts?: string;
  doubtsList?: NewsDoubt[];
  isRecommended?: boolean;
  credibilityLevel?: string;
  scoresDto?: Record<string, number>;
}

export interface NewsListResponse extends PageResult<NewsItem> {
  code: number;
}

export interface NewsSourceCategory {
  code: string;
  name: string;
  count: number;
}

export interface NewsSource {
  name: string;
  sourceName: string;
  tags?: string[];
  category?: string;
  categoryName?: string;
  region?: string;
  count?: number;
}

export interface NewsSourcesData {
  totalCount: number;
  sourceTotalCount: number;
  categories: NewsSourceCategory[];
  list: NewsSource[];
}

export interface NewsFilters {
  keyword: string;
  status: string;
  credibilityLevel: string;
  hasDoubt: string;
  sourceName: string;
  category: string;
  aiScoreMin: string;
  /** 发布日期（YYYY-MM-DD），为空表示全部日期；默认当天。 */
  publishDate: string;
  orderBy: string;
  orderDirection: string;
  pageNum: number;
}

export interface NewsConvertPayload {
  title?: string;
  targetDuration?: number;
  broadcastSlot?: string;
  reportAngle?: string;
  interviewSuggestion?: string;
}
