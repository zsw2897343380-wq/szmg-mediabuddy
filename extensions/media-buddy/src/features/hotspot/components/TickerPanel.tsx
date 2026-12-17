import { Flame } from "lucide-react";
import { Panel } from "@/components/ui";
import type { TickerData } from "../model/types";

export function TickerPanel({
  ticker,
  onOpenEvent,
}: {
  ticker: TickerData | null;
  onOpenEvent: (eventId: string) => void;
}) {
  return (
    <Panel className="ticker-panel">
      <div className="ticker-head">
        <span className="ticker-title">
          <Flame size={17} /> 深圳热点脉搏
        </span>
        <span className="muted-note">更新于 {ticker?.updatedAt || "—"}</span>
      </div>
      <div className="ticker-track">
        {(ticker?.items ?? []).map((item) => {
          const positive = (item.heatChange ?? 0) >= 0;
          return (
            <button
              key={`${item.rank}-${item.eventId}`}
              type="button"
              className="ticker-item"
              onClick={() => item.eventId && onOpenEvent(item.eventId)}
            >
              <span className="ticker-rank">
                {String(item.rank).padStart(2, "0")}
              </span>
              <span className="ticker-text">{item.text}</span>
              <span className={`delta ${positive ? "up" : "down"}`}>
                {positive ? "+" : ""}
                {item.heatChange ?? 0}
              </span>
            </button>
          );
        })}
        {ticker && ticker.items.length === 0 ? (
          <span className="muted-note">暂无脉搏数据</span>
        ) : null}
      </div>
    </Panel>
  );
}
