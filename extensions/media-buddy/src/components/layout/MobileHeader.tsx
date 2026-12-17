import { chatHome, inReferencePicker } from "@/services/mediaReference";
import type { ReactNode } from "react";
import { ArrowLeft, LogOut } from "lucide-react";
import { useAuth } from "@/features/auth/hooks/useAuth";

export function MobileHeader({
  title,
  action,
}: {
  title: string;
  action?: ReactNode;
}) {
  const { logout } = useAuth();

  return (
    <header className="mobile-header">
      <a
        className="mobile-icon-btn"
        style={inReferencePicker() ? { display: "none" } : undefined}
        href={chatHome()}
        aria-label="返回 MediaBuddy 聊天"
        title="返回 MediaBuddy 聊天"
      >
        <ArrowLeft size={20} />
      </a>
      <h1>{title}</h1>
      {action ?? (
        <button
          type="button"
          className="mobile-icon-btn"
          onClick={logout}
          aria-label="退出媒体业务账号"
          title="退出媒体业务账号"
        >
          <LogOut size={17} />
        </button>
      )}
    </header>
  );
}
