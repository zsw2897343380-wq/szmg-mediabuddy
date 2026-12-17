import {
  referenceFields,
  type ReferenceSnapshot,
} from "@/services/mediaReference";
import { getCredibilityMeta, getNewsTags } from "./news.utils";
import type { NewsItem } from "./types";

export function newsReference(item: NewsItem): ReferenceSnapshot {
  return {
    kind: "news",
    sourceId: item.id,
    title: item.title?.trim() || "未命名资讯",
    fields: referenceFields({
      来源: item.canonicalSourceName || item.sourceName,
      发布时间: item.publishTime,
      分类: item.category,
      作者: item.author,
      正文:
        item.contentText?.trim() ||
        "详情接口未提供正文，仅可分析已提供的信息。",
      原文链接: item.sourceUrl,
      可信等级: getCredibilityMeta(item.credibilityLevel).label,
      可信度: item.credibility,
      综合评分: item.totalScore,
      分项评分: item.scoresDto ?? item.scores,
      标签: getNewsTags(item),
      推荐角度: item.aiRecommendAngleSummary,
      疑点数量: item.doubtCount,
      疑点: item.doubtsList ?? item.doubts,
      资讯编号: item.id,
    }),
  };
}
