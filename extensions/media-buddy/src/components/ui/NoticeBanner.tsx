import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";

export type NoticeTone = "success" | "warning" | "info";

const TONE_META: Record<
  NoticeTone,
  { className: string; Icon: typeof CheckCircle2; role: "status" | "alert" }
> = {
  success: { className: "success-banner", Icon: CheckCircle2, role: "status" },
  warning: { className: "warn-banner", Icon: AlertTriangle, role: "alert" },
  info: { className: "info-banner", Icon: Info, role: "status" },
};

export function NoticeBanner({
  tone = "success",
  children,
}: {
  tone?: NoticeTone;
  children: ReactNode;
}) {
  const { className, Icon, role } = TONE_META[tone];
  return (
    <div className={className} role={role}>
      <Icon size={16} />
      <span>{children}</span>
    </div>
  );
}
