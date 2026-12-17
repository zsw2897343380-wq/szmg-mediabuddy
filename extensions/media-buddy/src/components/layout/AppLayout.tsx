import { chatHome, inReferencePicker } from "@/services/mediaReference";
import { useEffect } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";

import { ArrowLeft, LogOut } from "lucide-react";
import { useAuth } from "@/features/auth/hooks/useAuth";

const modules = [
  ["hotspot", "热点助手"],
  ["news", "资讯汇聚"],
  ["studio", "AI 配音"],
  ["review", "视频审核"],
] as const;

export function AppLayout() {
  const { logout } = useAuth();
  const location = useLocation();
  const modulePath = location.pathname.split("/")[1];

  // 切换一级模块时回到页面顶部；模块内打开 / 关闭详情抽屉时保持原列表滚动位置。
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [modulePath]);

  return (
    <div className="app-shell">
      <header className="topbar desktop-navigation">
        <a
          className="topbar-brand"
          style={inReferencePicker() ? { display: "none" } : undefined}
          href={chatHome()}
          aria-label="返回 MediaBuddy 聊天"
        >
          <ArrowLeft size={18} /> MediaBuddy
        </a>
        <nav className="topbar-nav" aria-label="媒体工作台">
          {modules.map(([path, label]) => (
            <NavLink
              key={path}
              to={"/" + path}
              className={({ isActive }) =>
                isActive ? "topbar-item topbar-item-active" : "topbar-item"
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <button
          type="button"
          className="icon-btn"
          title="退出媒体业务账号"
          aria-label="退出媒体业务账号"
          onClick={logout}
        >
          <LogOut size={17} />
        </button>
      </header>
      <div className="shell-main">
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
