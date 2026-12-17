import {
  ArrowDownRight,
  ArrowUpRight,
  Clock3,
  Flame,
  Newspaper,
  Video,
} from "lucide-react";
import type { KeyboardEvent } from "react";
import { Badge } from "@/components/ui";
import { formatNumber } from "@/shared/utils/format";
import { getHotspotLevelTone } from "../model/hotspot.utils";
import type { HotspotCard as HotspotCardModel } from "../model/types";

export function HotspotCard({
  item,
  onOpen,
}: {
  item: HotspotCardModel;
  onOpen: (eventId: string) => void;
}) {
  const positive = (item.heatChange ?? 0) >= 0;

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onOpen(item.eventId);
    }
  };

  return (
    <article
      className="hotspot-card"
      role="button"
      tabIndex={0}
      onClick={() => onOpen(item.eventId)}
      onKeyDown={handleKeyDown}
    >
      <div className="hotspot-top">
        <Badge tone={getHotspotLevelTone(item.eventLevel)}>
          {item.eventLevel || "—"} 级
        </Badge>
        <span className="hotspot-cat">
          {item.category || "未分类"}
          {item.prov || item.city
            ? ` · ${item.prov}${item.city ? ` ${item.city}` : ""}`
            : ""}
        </span>
        <span className="hotspot-time">
          <Clock3 size={12} /> {item.eventTime?.slice(5, 16) || "—"}
        </span>
      </div>
      <h3>{item.title || "未命名事件"}</h3>
      <p className="hotspot-desc">{item.description || "暂无摘要"}</p>
      <div className="hotspot-metrics">
        <div className="heat-block">
          <span className="heat-label">
            <Flame size={13} /> 热度
          </span>
          <strong>{formatNumber(item.heat)}</strong>
          <span className={`delta ${positive ? "up" : "down"}`}>
            {positive ? (
              <ArrowUpRight size={13} />
            ) : (
              <ArrowDownRight size={13} />
            )}
            {positive ? "+" : ""}
            {item.heatChange ?? 0}
          </span>
        </div>
        <div className="metric-mini">
          <span>
            <Newspaper size={12} /> {formatNumber(item.articleNum)}
          </span>
          <span>
            <Video size={12} /> {formatNumber(item.videoNum)}
          </span>
          <span>阅读 {formatNumber(item.readCount)}</span>
        </div>
      </div>
    </article>
  );
}
