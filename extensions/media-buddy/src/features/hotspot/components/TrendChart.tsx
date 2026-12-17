import { useId } from "react";
import { formatNumber } from "@/shared/utils/format";
import type { TrendPoint } from "../model/types";

export function TrendChart({ points }: { points: TrendPoint[] }) {
  const gradientId = `trend-fill-${useId().replace(/:/g, "")}`;
  const clean = points.filter((point) => typeof point.value === "number");

  if (clean.length < 2) {
    return <div className="chart-empty">暂无足够趋势数据</div>;
  }

  const width = 640;
  const height = 180;
  const pad = 18;
  const values = clean.map((point) => point.value ?? 0);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const coords = clean.map((point, index) => {
    const x = pad + (index / (clean.length - 1)) * (width - pad * 2);
    const y =
      height - pad - (((point.value ?? 0) - min) / span) * (height - pad * 2);
    return { x, y };
  });
  const polyline = coords.map((point) => `${point.x},${point.y}`).join(" ");
  const area = `${pad},${height - pad} ${polyline} ${width - pad},${height - pad}`;
  const first = clean[0]?.time?.slice(5, 16) ?? "";
  const last = clean[clean.length - 1]?.time?.slice(5, 16) ?? "";

  return (
    <div className="trend-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="热度趋势">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e4573d" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#e4573d" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line
          x1={pad}
          y1={height - pad}
          x2={width - pad}
          y2={height - pad}
          className="chart-axis"
        />
        <polygon points={area} fill={`url(#${gradientId})`} />
        <polyline points={polyline} className="chart-line" />
        {coords.map((point, index) => (
          <circle
            key={index}
            cx={point.x}
            cy={point.y}
            r="3"
            className="chart-dot"
          />
        ))}
      </svg>
      <div className="chart-labels">
        <span>{first}</span>
        <span>
          区间 {formatNumber(min)} – {formatNumber(max)}
        </span>
        <span>{last}</span>
      </div>
    </div>
  );
}
