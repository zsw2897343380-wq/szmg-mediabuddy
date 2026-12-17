import {
  referenceFields,
  type ReferenceSnapshot,
} from "@/services/mediaReference";
import type { HotspotDetail, TrendPoint } from "./types";

export function hotspotReference(
  detail: HotspotDetail,
  trends: TrendPoint[],
): ReferenceSnapshot {
  return {
    kind: "hotspot",
    sourceId: detail.eventId,
    title: detail.title?.trim() || "未命名热点",
    fields: referenceFields({
      当前热度: detail.heat,
      热度变化: detail.heatChange,
      浏览量: detail.readCount,
      事件等级: detail.eventLevel,
      类别: detail.category,
      地区: [detail.prov, detail.city].filter(Boolean).join(" "),
      发现时间: detail.discoveredAt,
      图文数量: detail.articleNum,
      视频数量: detail.videoNum,
      事件摘要: detail.summary,
      热度趋势: (trends.length ? trends : detail.heatTrend)?.map(
        ({ time, value }) => ({ time, value }),
      ),
      事件时间线: detail.timeline,
      相关报道总数: detail.relatedArticleTotal,
      相关报道: detail.relatedArticles?.map(
        ({ title, source, time, heat, url, type }) => ({
          title,
          source,
          time,
          heat,
          url,
          type,
        }),
      ),
      事件链接: detail.url,
      事件编号: detail.eventId,
    }),
  };
}
