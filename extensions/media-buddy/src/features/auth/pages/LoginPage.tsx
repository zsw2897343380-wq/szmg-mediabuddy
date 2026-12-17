import { useState, type FormEvent } from "react";
import { Loader2, Eye, EyeOff, Newspaper } from "lucide-react";
import { ErrorBanner } from "@/components/ui";
import { getErrorMessage } from "@/services/http";
import { useAuth } from "../hooks/useAuth";

export default function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [visible, setVisible] = useState(false);
  const clearFormError = () => {
    setError("");
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!username.trim() || !password) {
      setError("请输入外部系统账号和密码");
      return;
    }

    setBusy(true);
    setError("");
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <aside className="auth-masthead">
        <div className="auth-masthead-brand">
          <span className="brand-mark">
            <Newspaper size={21} />
          </span>
          <strong>MediaBuddy</strong>
        </div>
        <div className="auth-masthead-main">
          <p className="auth-masthead-headline">从线索发现到成片审核</p>
          <p className="auth-masthead-desc">
            资讯汇聚、热点追踪、AI 配音和视频审核。
          </p>
        </div>
        <p className="auth-masthead-foot">融媒采编与生产工作台</p>
      </aside>

      <form className="auth-card" onChange={clearFormError} onSubmit={submit}>
        <div className="auth-form-head">
          <h1>登录工作台</h1>
          <p>请使用外部业务系统的账号登录。</p>
        </div>
        <label className="field">
          <span className="field-label">账号</span>
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="请输入账号"
            disabled={busy}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
          />
        </label>
        <div className="field">
          <label className="field-label" htmlFor="password">
            密码
          </label>
          <div className="password-input">
            <input
              id="password"
              type={visible ? "text" : "password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={busy}
              placeholder="请输入密码"
              autoComplete="current-password"
              enterKeyHint="go"
            />
            <button
              type="button"
              aria-label={visible ? "隐藏密码" : "显示密码"}
              onClick={() => setVisible(!visible)}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </div>
        {error ? <ErrorBanner message={error} /> : null}
        <div className="auth-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? (
              <>
                <Loader2 size={16} className="spin" />
                正在登录…
              </>
            ) : (
              "登录"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
