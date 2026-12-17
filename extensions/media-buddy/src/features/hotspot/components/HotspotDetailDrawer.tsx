import { ReferenceAction } from "@/components/ui/ReferenceAction";
import { hotspotReference } from "../model/reference";
import { ExternalLink } from "lucide-react";
import {
  Badge,
  Drawer,
  EmptyBlock,
  ErrorBanner,
  LoadingBlock,
  SectionTitle,
  StatCard,
} from "@/components/ui";
import { formatNumber } from "@/shared/utils/format";
import { getHotspotLevelTone } from "../model/hotspot.utils";
import type { HotspotDetail, TrendPoint } from "../model/types";
import { TrendChart } from "./TrendChart";

interface HotspotDetailDrawerProps {
  open: boolean;
  detail: HotspotDetail | null;
  trends: TrendPoint[];
  loading: boolean;
  error: string;
  onClose: () => void;
  onRetry?: () => void;
}

export function HotspotDetailDrawer({
  open,
  detail,
  trends,
  loading,
  error,
  onClose,
  onRetry,
}: HotspotDetailDrawerProps) {
  const title = detail?.title?.trim();
  const heatChange = detail?.heatChange;
  const trendPoints = trends.length ? trends : (detail?.heatTrend ?? []);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="热点详情"
      backLabel="返回热点列表"
      footer={
        detail && title ? (
          <ReferenceAction
            key={detail.eventId}
            disabled={loading}
            snapshot={hotspotReference(detail, trendPoints)}
          >
            交给 MediaBuddy 分析
          </ReferenceAction>
        ) : null
      }
    >
      {loading && !detail ? (
        <LoadingBlock />
      ) : (
        <div className="detail-stack">
          {error ? <ErrorBanner message={error} onRetry={onRetry} /> : null}
          {detail ? (
            <>
              <h2 className="hotspot-detail-title">{title || "未命名热点"}</h2>
              <div className="detail-meta">
                <Badge tone={getHotspotLevelTone(detail.eventLevel)}>
                  {detail.eventLevel || "—"} 级
                </Badge>
                <Badge tone="neutral">{detail.category || "未分类"}</Badge>
                {detail.prov || detail.city ? (
                  <span>
                    {detail.prov} {detail.city}
                  </span>
                ) : null}
                <span>发现于 {detail.discoveredAt || "—"}</span>
              </div>
              {detail.summary ? (
                <p className="article-text">{detail.summary}</p>
              ) : null}

              <div className="stat-grid compact hotspot-detail-stats">
                <StatCard label="当前热度" value={formatNumber(detail.heat)} />
                <StatCard
                  label="热度变化"
                  value={
                    heatChange == null
                      ? "—"
                      : `${heatChange > 0 ? "↑ " : heatChange < 0 ? "↓ " : ""}${formatNumber(Math.abs(heatChange))}`
                  }
                />
                <StatCard label="事件等级" value={detail.eventLevel || "—"} />
                <StatCard
                  label="浏览量"
                  value={formatNumber(detail.readCount)}
                />
                <StatCard
                  label="图文数量"
                  value={formatNumber(detail.articleNum)}
                />
                <StatCard
                  label="视频数量"
                  value={formatNumber(detail.videoNum)}
                />
              </div>

              <div>
                <SectionTitle title="热度趋势" subtitle="近 7 天热度变化" />
                <TrendChart points={trendPoints} />
              </div>

              <div>
                <SectionTitle
                  title={`相关报道（${formatNumber(
                    detail.relatedArticleTotal ??
                      detail.relatedArticles?.length ??
                      0,
                  )}）`}
                />
                <div className="article-list">
                  {(detail.relatedArticles ?? [])
                    .slice(0, 15)
                    .map((article, index) => (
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
                            {article.source || "未知来源"} ·{" "}
                            {article.time || "时间未知"} · 热度{" "}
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
            </>
          ) : !error ? (
            <EmptyBlock
              title="未找到该热点事件"
              hint="事件可能已下线，或链接地址有误"
            />
          ) : null}
        </div>
      )}
    </Drawer>
  );
}
