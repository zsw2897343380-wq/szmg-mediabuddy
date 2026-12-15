export interface R<T> {
  code: number;
  msg?: string;
  data: T;
}

export interface TableData<T> {
  code?: number;
  msg?: string;
  total: number;
  rows: T[];
}

export interface SessionInfo {
  authenticated: boolean;
  username?: string | null;
  expire_in?: number | null;
  base_url?: string;
  client_id?: string;
  auto_login_available?: boolean;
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
  doubtsList?: { text?: string; status?: string; reason?: string }[];
  isRecommended?: boolean;
  credibilityLevel?: string;
  scoresDto?: Record<string, number>;
}

export interface NewsListResponse extends TableData<NewsItem> {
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

export interface HotspotPage {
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
  heatTrend?: { time?: string; value?: number }[];
  relatedArticles?: {
    type?: string;
    title?: string;
    source?: string;
    url?: string;
    time?: string;
    heat?: number;
  }[];
  relatedArticleTotal?: number;
}

export interface TrendPoint {
  time?: string;
  value?: number;
}

export interface RoughCutTask {
  id: string;
  taskType?: string;
  algoTaskId?: string;
  status?: string;
  progress?: number;
  currentStep?: string;
  sourceType?: string;
  resourceIdList?: string[];
  fileUrlList?: string[];
  resultUrlList?: string[];
  roughCutResult?: {
    videoSegments?: Record<string, unknown>[];
    subtitleUrl?: string;
  } | null;
  errorMsg?: string | null;
  createTime?: string;
  updateTime?: string;
}

export interface NotReadyItem {
  resourceId?: string | number;
  name?: string;
  sourceType?: string;
  tagStatus?: string;
  tip?: string;
}

export interface ReviewFile {
  id: string;
  fileId?: string;
  name?: string;
  fileIdUrl?: string;
  previewFileIdUrl?: string;
  thumbnailIdUrl?: string | null;
  sourceType?: string;
  type?: string;
  fileSize?: number;
  createTime?: string;
  updateTime?: string;
}

export interface ReviewNode {
  id?: string;
  flowStatusName?: string | null;
  nodeCode?: string;
  nodeName?: string;
  nodeType?: number;
  instanceId?: string;
  taskId?: string;
  flowStatus?: string;
  message?: string | null;
  approver?: string | null;
  approveName?: string | null;
  createTime?: string | null;
  updateTime?: string | null;
  isCurrentNode?: boolean;
}

export interface ReviewTaskRow {
  fileResourceVo?: ReviewFile;
  nodeStatusVo?: ReviewNode | null;
  flowHisTaskVos?: ReviewNode[] | null;
  commentVos?: ReviewComment[] | null;
}

export interface ReviewComment {
  id?: string;
  fileId?: string;
  timePoint?: number;
  content?: string;
  commentType?: string;
  createTime?: string;
  createByName?: string;
  createBy?: string;
  [key: string]: unknown;
}

export interface ReviewDetail {
  fileResourceVo?: ReviewFile;
  nodeStatusVo?: ReviewNode | null;
  flowHisTaskVos?: ReviewNode[] | null;
  commentVos?: ReviewComment[] | null;
}
