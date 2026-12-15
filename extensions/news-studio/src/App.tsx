import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import {
  Clapperboard,
  ExternalLink,
  Flame,
  Loader2,
  LogIn,
  LogOut,
  Newspaper,
  Scissors,
  ShieldAlert,
} from "lucide-react";
import { ApiError, AUTH_EVENT, apiGet, apiPost, errorMessage, getOctopToken } from "./api";
import type { SessionInfo } from "./types";
import { ErrorBanner } from "./ui";
import NewsPage from "./pages/NewsPage";
import HotspotPage from "./pages/HotspotPage";
import RoughCutPage from "./pages/RoughCutPage";
import ReviewPage from "./pages/ReviewPage";

const NAV_ITEMS = [
  {
    to: "/news",
    label: "资讯汇集",
    en: "NEWS",
    icon: Newspaper,
    desc: "信源与线索",
  },
  {
    to: "/hotspot",
    label: "热点助手",
    en: "HOTSPOT",
    icon: Flame,
    desc: "搜索与预测",
  },
  {
    to: "/rough-cut",
    label: "粗剪",
    en: "ROUGH CUT",
    icon: Scissors,
    desc: "算法任务",
  },
  {
    to: "/review",
    label: "视频审核",
    en: "REVIEW",
    icon: Clapperboard,
    desc: "流程与评论",
  },
];

function OctopLoginScreen() {
  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="brand-lockup">
          <span className="brand-mark">
            <Newspaper size={22} />
          </span>
          <div>
            <strong>热点工坊</strong>
            <span>NEWS DESK</span>
          </div>
        </div>
        <h1>请先登录 Octop</h1>
        <p>
          该工作台复用 Octop 的登录态与接口鉴权。请先在 Octop 管理端完成登录，再回到当前页面。
        </p>
        <div className="auth-actions">
          <a className="btn btn-primary" href="/login">
            <LogIn size={16} /> 前往登录
          </a>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => window.location.reload()}
          >
            已登录，刷新页面
          </button>
        </div>
        <p className="auth-foot">路径前缀：/news-studio · 同源代理：/api/news-studio</p>
      </div>
    </div>
  );
}

function ExternalLoginScreen({
  session,
  onSuccess,
}: {
  session: SessionInfo;
  onSuccess: () => void;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await apiPost<SessionInfo>(
        "/login",
        {
          username: username.trim() || null,
          password: password || null,
        },
        false,
      );
      onSuccess();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const useDefault = async () => {
    setBusy(true);
    setError("");
    try {
      await apiPost<SessionInfo>("/login", {}, false);
      onSuccess();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand-lockup">
          <span className="brand-mark">
            <Newspaper size={22} />
          </span>
          <div>
            <strong>热点工坊</strong>
            <span>NEWS DESK</span>
          </div>
        </div>
        <h1>连接外部业务系统</h1>
        <p>
          Octop 后端会使用 RSA + AES 加密登录请求，并在服务端缓存外部系统令牌；浏览器不会接触外部账号密码或令牌。
        </p>
        <label className="field">
          <span className="field-label">外部系统账号</span>
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="username"
            autoComplete="username"
          />
        </label>
        <label className="field">
          <span className="field-label">外部系统密码</span>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="password"
            autoComplete="current-password"
          />
        </label>
        {error ? <ErrorBanner message={error} /> : null}
        <div className="auth-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? <Loader2 size={16} className="spin" /> : <LogIn size={16} />}
            登录外部系统
          </button>
          {session.auto_login_available ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => void useDefault()}
            >
              使用服务端配置账号登录
            </button>
          ) : null}
        </div>
        <p className="auth-foot">
          上游地址：{session.base_url || "—"} · clientId {session.client_id || "—"}
        </p>
      </form>
    </div>
  );
}

function Shell({
  session,
  onLogout,
}: {
  session: SessionInfo;
  onLogout: () => void;
}) {
  const location = useLocation();
  const active =
    NAV_ITEMS.find((item) => location.pathname.startsWith(item.to)) ?? NAV_ITEMS[0];
  const upstreamHost = (() => {
    try {
      return session.base_url ? new URL(session.base_url).host : "";
    } catch {
      return session.base_url || "";
    }
  })();

  return (
    <div className="app-shell">
      <header className="mobile-header">
        <div className="mobile-brand">
          <span className="brand-mark">
            <Newspaper size={18} />
          </span>
          <div>
            <strong>热点工坊</strong>
            <span>
              {session.username || "已连接"} · {upstreamHost || "NEWS DESK"}
            </span>
          </div>
        </div>
        <div className="mobile-header-actions">
          <a
            className="mobile-icon-btn"
            href="/"
            aria-label="返回 Octop"
            title="返回 Octop"
          >
            <ExternalLink size={17} />
          </a>
          <button
            type="button"
            className="mobile-icon-btn"
            onClick={onLogout}
            aria-label="退出外部账号"
            title="退出外部账号"
          >
            <LogOut size={17} />
          </button>
        </div>
      </header>

      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-mark">
            <Newspaper size={20} />
          </span>
          <div className="brand-copy">
            <strong>热点工坊</strong>
            <span>NEWS DESK</span>
          </div>
        </div>
        <div className="path-chip">
          <span>PATH</span>
          <code>/news-studio</code>
        </div>

        <nav className="side-nav" aria-label="项目模块">
          {NAV_ITEMS.map((item, index) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `side-item${isActive ? " side-item-active" : ""}`
                }
              >
                <span className="side-index">0{index + 1}</span>
                <Icon size={18} />
                <span className="side-copy">
                  <strong>{item.label}</strong>
                  <em>{item.en} · {item.desc}</em>
                </span>
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-foot">
          <div className="session-card">
            <span className="session-dot" />
            <div>
              <strong>{session.username || "已连接"}</strong>
              <span>{upstreamHost || "外部系统"}</span>
            </div>
          </div>
          <div className="sidebar-actions">
            <a className="side-link" href="/">
              返回 Octop
            </a>
            <button type="button" className="side-link danger" onClick={onLogout}>
              <LogOut size={13} /> 退出外部账号
            </button>
          </div>
        </div>
      </aside>

      <div className="shell-main">
        <header className="topbar">
          <div className="crumbs">
            <span className="crumb-root">项目</span>
            <span>/</span>
            <code>/news-studio{location.pathname.replace(/\/+$/, "") || "/news"}</code>
          </div>
          <div className="topbar-right">
            <span className="env-pill">
              <span className="pulse-dot" /> 联调环境
            </span>
            <span className="topbar-module">
              {active.label}
              <em>{active.en}</em>
            </span>
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>

      <nav className="mobile-tabbar" aria-label="移动端项目模块">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `mobile-tab${isActive ? " mobile-tab-active" : ""}`
              }
            >
              <Icon size={20} />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [octopMissing, setOctopMissing] = useState(false);

  const refreshSession = useCallback(async () => {
    if (!getOctopToken()) {
      setOctopMissing(true);
      setSession(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const info = await apiGet<SessionInfo>("/session", {}, false);
      setOctopMissing(false);
      setSession(info);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      if (code === "OCTOP_LOGIN_REQUIRED" || code === "MISSING_CREDENTIALS") {
        setOctopMissing(true);
      } else if (code === "NEWS_STUDIO_AUTH_REQUIRED") {
        setSession({ authenticated: false });
      }
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
    const handler = () => void refreshSession();
    window.addEventListener(AUTH_EVENT, handler);
    return () => window.removeEventListener(AUTH_EVENT, handler);
  }, [refreshSession]);

  const logout = async () => {
    try {
      await apiPost("/logout", undefined, false);
    } catch {
      // Ignore logout network errors; refresh shows the actual state.
    }
    await refreshSession();
  };

  if (loading && !session && !octopMissing) {
    return (
      <div className="boot-screen">
        <Loader2 size={26} className="spin" />
        <span>正在连接热点工坊…</span>
      </div>
    );
  }
  if (octopMissing) return <OctopLoginScreen />;
  if (!session?.authenticated) {
    return (
      <div className="auth-wrap">
        {error ? (
          <div className="auth-error-wrap">
            <ErrorBanner message={error} onRetry={() => void refreshSession()} />
          </div>
        ) : null}
        <ExternalLoginScreen
          session={session ?? { authenticated: false }}
          onSuccess={() => void refreshSession()}
        />
        <div className="auth-hint">
          <ShieldAlert size={14} />
          若看不到登录页，说明 Octop 会话已过期，请刷新或重新登录 Octop。
        </div>
      </div>
    );
  }

  return (
    <Routes>
      <Route element={<Shell session={session} onLogout={logout} />}>
        <Route index element={<Navigate to="/news" replace />} />
        <Route path="news" element={<NewsPage />} />
        <Route path="news/:newsId" element={<NewsPage />} />
        <Route path="hotspot" element={<HotspotPage />} />
        <Route path="hotspot/events/:eventId" element={<HotspotPage />} />
        <Route path="rough-cut" element={<RoughCutPage />} />
        <Route path="rough-cut/task/:taskId" element={<RoughCutPage />} />
        <Route path="review" element={<ReviewPage />} />
        <Route path="review/:fileId" element={<ReviewPage />} />
        <Route path="*" element={<Navigate to="/news" replace />} />
      </Route>
    </Routes>
  );
}
