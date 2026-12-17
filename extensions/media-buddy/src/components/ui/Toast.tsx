import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, X } from "lucide-react";

export type ToastTone = "success" | "warning" | "error";

const TONE_META: Record<ToastTone, { Icon: typeof CheckCircle2; live: "polite" | "assertive" }> = {
  success: { Icon: CheckCircle2, live: "polite" },
  warning: { Icon: AlertTriangle, live: "polite" },
  error: { Icon: AlertTriangle, live: "assertive" },
};

/**
 * 全局浮动提示：用于列表页上的操作反馈（重试、创建校验等）。
 * 固定在视口内，避免移动端用户在长页面底部操作后看不到顶部横幅。
 * 层级低于 Drawer（40），高于移动端底部 Tab（30）。
 */
export function Toast({
  tone = "success",
  message,
  onDismiss,
}: {
  tone?: ToastTone;
  message: string;
  onDismiss?: () => void;
}) {
  const { Icon, live } = TONE_META[tone];

  return createPortal(
    <div
      className={`app-toast app-toast-${tone}`}
      role={tone === "error" ? "alert" : "status"}
      aria-live={live}
    >
      <Icon size={16} className="app-toast-icon" />
      <span className="app-toast-message">{message}</span>
      {onDismiss ? (
        <button type="button" className="app-toast-close" aria-label="关闭提示" onClick={onDismiss}>
          <X size={15} />
        </button>
      ) : null}
    </div>,
    document.body,
  );
}
