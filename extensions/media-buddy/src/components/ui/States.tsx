import { Inbox, Loader2 } from "lucide-react";

export function LoadingBlock({ label = "正在加载…" }: { label?: string }) {
  return (
    <div className="state-block" role="status" aria-live="polite">
      <Loader2 size={20} className="spin" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyBlock({ title = "暂无数据", hint }: { title?: string; hint?: string }) {
  return (
    <div className="state-block empty">
      <Inbox size={26} />
      <strong>{title}</strong>
      {hint ? <span>{hint}</span> : null}
    </div>
  );
}
