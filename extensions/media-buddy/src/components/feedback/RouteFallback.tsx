import { Loader2 } from "lucide-react";

export function RouteFallback() {
  return (
    <div className="boot-screen" role="status" aria-live="polite">
      <Loader2 size={22} className="spin" />
      <span>正在加载模块…</span>
    </div>
  );
}
