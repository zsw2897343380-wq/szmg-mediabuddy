import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";

export function AppLayout() {
  const location = useLocation();
  const modulePath = location.pathname.split("/")[1];

  // 切换一级模块时回到页面顶部；模块内打开 / 关闭详情抽屉时保持原列表滚动位置。
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [modulePath]);

  return (
    <div className="app-shell">
      <div className="shell-main">
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
