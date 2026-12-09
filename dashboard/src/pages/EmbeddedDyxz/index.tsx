import { useChatStarters } from "../../hooks/useChatStarters";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Drawer } from "antd";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Clock3,
  SquarePlus,
  Menu,
  RefreshCw,
  Plus,
  X,
  Square,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { dyxzApi } from "../../api/modules/dyxz";
import { embeddedDyxzApi } from "../../api/modules/embeddedDyxz";
import {
  octopThreadsApi,
  type OctopThread,
} from "../../api/modules/octopThreads";
import { uploadFile } from "../../api/modules/upload";
import {
  isMfaChallenge,
  type LoginResponse,
  type MfaChallengeResponse,
  type OctopUser,
} from "../../api/modules/auth";
import { CurrentUserProvider } from "../../hooks/useCurrentUser";
import PageLoading from "../../components/PageLoading";
import { UNAUTHORIZED_EVENT } from "../../api/request";
import { getEmbeddedToken, setEmbeddedToken } from "../../api/embeddedSession";
import { isImeComposing } from "../../utils/ime";
import { apiErrorMessage, parseApiError } from "../../utils/apiError";
import { inferKindFromNameAndMime } from "../Chat/utils/chatAttachments";
import { useChat, type ChatAttachment } from "../Chat/hooks/useChat";
import * as chatStore from "../Chat/hooks/chatStore";
import { nativeCredential, NativeLoginError } from "./nativeLogin";
import MfaVerification from "./MfaVerification";
import EmbeddedMessages from "./EmbeddedMessages";
import EmbeddedNavigation from "./EmbeddedNavigation";
import { useClientMenus } from "../../hooks/useClientMenus";
import styles from "./index.module.less";

type Identity = { uid: string; token: string; expiresAt: number };
const EmbeddedRoutes = lazy(() => import("./EmbeddedRoutes"));

export default function EmbeddedDyxz() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const home = location.pathname === "/";
  const [user, setUser] = useState<OctopUser | null>(null);
  const [businessAuthorized, setBusinessAuthorized] = useState(false);
  const [offset, setOffset] = useState(0);
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<"auto" | "disabled" | "enabled">("auto");
  const [agentId, setAgentId] = useState<string | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const menus = useClientMenus();
  const [sheet, setSheet] = useState<"history" | "features" | null>(null);
  const [history, setHistory] = useState<OctopThread[]>([]);
  const [challenge, setChallenge] = useState<MfaChallengeResponse | null>(null);
  const mfaResolve = useRef<((result: LoginResponse) => void) | null>(null);
  const operation = useRef<AbortController | null>(null);
  const silentOperation = useRef<AbortController | null>(null);
  const identity = useRef<Identity | null>(null);
  const ownedSessions = useRef(new Set<string>());
  const fileInput = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const scrollArea = useRef<HTMLElement>(null);
  const stickToBottom = useRef(true);
  const chat = useChat(threadId, agentId);
  const { loadHistory } = chat;
  useEffect(() => {
    const textarea = input.current;
    if (!textarea || !home) return;
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [draft, home]);

  useEffect(() => {
    const sessions = ownedSessions.current;
    setEmbeddedToken("");
    return () => {
      operation.current?.abort();
      for (const id of sessions) chatStore.removeSession(id);
      chatStore.resetChatSessions();
      setEmbeddedToken("");
    };
  }, []);

  const starters = useChatStarters(`${agentId ?? ""}/${threadId ?? ""}`);
  const { config, label } = starters;
  const selected = starters.capsule;
  const suggestions = selected
    ? selected.templates.map((item) => ({
        id: item.id,
        title: label(item.title, item.title_en),
        prompt: label(item.prompt, item.prompt_en),
      }))
    : ["task", "plan", "analyze", "result", "refine", "remember"].map((id) => ({
        id,
        title: t(`embedded.suggestions.${id}.title`),
        prompt: t(`embedded.suggestions.${id}.prompt`),
      }));

  useEffect(() => {
    if (threadId && agentId) void loadHistory(threadId);
  }, [threadId, agentId, loadHistory]);

  useEffect(() => {
    if (threadId && stickToBottom.current && scrollArea.current) {
      scrollArea.current.scrollTop = scrollArea.current.scrollHeight;
    }
  }, [chat.messages, busy, threadId]);

  function clearConversation() {
    for (const id of ownedSessions.current) chatStore.removeSession(id);
    ownedSessions.current.clear();
    chatStore.resetChatSessions();
    setThreadId(null);
    setAgentId(null);
    setHistory([]);
  }

  function assertActive(signal: AbortSignal) {
    if (signal.aborted) throw new NativeLoginError("cancelled");
  }

  async function authenticate(
    signal: AbortSignal,
    silent = false,
  ): Promise<boolean> {
    const localToken =
      import.meta.env.DEV &&
      ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
        ? import.meta.env.VITE_DYXZ_DEV_TOKEN?.trim()
        : "";
    if (localToken) {
      if (getEmbeddedToken() !== localToken) setEmbeddedToken(localToken);
      const me = await embeddedDyxzApi.session(signal);
      assertActive(signal);
      setUser(me);
      return false;
    }
    let credential = await nativeCredential(signal, {
      silent,
    });
    assertActive(signal);
    const previous = identity.current;
    const clearChangedAccount = () => {
      if (!previous || previous.uid === credential.uid) return false;
      clearConversation();
      setUser(null);
      setEmbeddedToken("");
      setNotice(t("embedded.accountChanged"));
      return true;
    };
    let changed = clearChangedAccount();
    if (
      previous?.uid === credential.uid &&
      previous.token === credential.token &&
      previous.expiresAt > Date.now() + 30000 &&
      getEmbeddedToken()
    ) {
      try {
        const me = await embeddedDyxzApi.session(signal);
        assertActive(signal);
        setUser(me);
        return false;
      } catch (error) {
        const code = parseApiError(error)?.code;
        if (
          code !== "AUTH_FAILED" &&
          code !== "TOKEN_EXPIRED" &&
          !(
            error instanceof Error &&
            error.message.startsWith("Request failed: 401")
          )
        )
          throw error;
      }
    }
    // Never retain an old local identity when native verification fails.
    setEmbeddedToken("");
    let result: LoginResponse | MfaChallengeResponse;
    try {
      result = await dyxzApi.exchange(credential, signal);
    } catch (error) {
      assertActive(signal);
      if (parseApiError(error)?.code !== "DYXZ_INVALID_CREDENTIALS")
        throw error;
      // A signed-in app can outlive the SDK's cached member token. Refresh only
      // once after a credential rejection; do not retry service/config errors.
      credential = await nativeCredential(signal, {
        refresh: true,
        silent,
      });
      assertActive(signal);
      changed = clearChangedAccount() || changed;
      result = await dyxzApi.exchange(credential, signal);
    }
    assertActive(signal);
    if (isMfaChallenge(result)) {
      if (silent) return false;
      const pending = result;
      result = await new Promise<LoginResponse>((resolve, reject) => {
        const abort = () => {
          mfaResolve.current = null;
          setChallenge(null);
          reject(new NativeLoginError("cancelled"));
        };
        signal.addEventListener("abort", abort, { once: true });
        mfaResolve.current = (value) => {
          signal.removeEventListener("abort", abort);
          mfaResolve.current = null;
          setChallenge(null);
          resolve(value);
        };
        setChallenge(pending);
      });
    }
    assertActive(signal);
    setEmbeddedToken(result.access_token);
    const me = await embeddedDyxzApi.session(signal);
    assertActive(signal);
    setUser(me);
    identity.current = {
      ...credential,
      expiresAt: Date.now() + result.expires_in * 1000,
    };
    return changed;
  }

  async function withIdentity(
    action: (signal: AbortSignal, changed: boolean) => Promise<void>,
    options: { silent?: boolean; allowStreaming?: boolean } = {},
  ) {
    if (!options.silent && operation.current === silentOperation.current) {
      operation.current?.abort();
      operation.current = null;
    }
    if (operation.current || (chat.isStreaming && !options.allowStreaming))
      return;
    const controller = new AbortController();
    operation.current = controller;
    if (options.silent) silentOperation.current = controller;
    else {
      setBusy(true);
      setNotice("");
    }
    try {
      const changed = await authenticate(controller.signal, options.silent);
      assertActive(controller.signal);
      await action(controller.signal, changed);
    } catch (error) {
      if (options.silent || operation.current !== controller) return;
      if (controller.signal.aborted) setNotice(t("embedded.cancelled"));
      else if (error instanceof NativeLoginError)
        setNotice(t(`embedded.${error.reason}`));
      else setNotice(apiErrorMessage(error, t("embedded.failed"), t));
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setBusy(false);
      }
    }
  }

  async function resolveAgent(signal: AbortSignal, changed: boolean) {
    if (agentId && !changed) return agentId;
    const result = await embeddedDyxzApi.defaultAgent(signal);
    assertActive(signal);
    setAgentId(result.agent_id);
    return result.agent_id;
  }

  // The shell and home draft stay mounted while business pages change. A direct
  // link gets the same native login gate as a menu click, before any page API.
  const enterPage = useRef<(silent?: boolean) => void>(() => {});
  enterPage.current = (silent = false) => {
    void withIdentity(async () => setBusinessAuthorized(true), {
      silent,
      allowStreaming: true,
    });
  };
  useEffect(() => {
    setBusinessAuthorized(false);
    if (!home) enterPage.current(true);
    else void withIdentity(async () => {}, { silent: true });
    return () => {
      operation.current?.abort();
      operation.current = null;
      setBusy(false);
    };
  }, [home]);

  useEffect(() => {
    const expired = () => {
      setUser(null);
      setBusinessAuthorized(false);
      setNotice(t("embedded.sessionExpired"));
    };
    window.addEventListener(UNAUTHORIZED_EVENT, expired);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, expired);
  }, [t]);

  function send() {
    const text = draft.trim();
    if (!text && !files.length) return;
    void withIdentity(async (signal, changed) => {
      const agent = await resolveAgent(signal, changed);
      const attachments: ChatAttachment[] = [];
      for (const file of files) {
        const result = await uploadFile(agent, file, signal);
        assertActive(signal);
        attachments.push({
          url: result.access_url || result.url,
          filename: result.filename,
          mediaType: result.media_type,
          workspacePath: result.workspace_path || result.path,
          kind: inferKindFromNameAndMime(result.media_type, file.name),
        });
      }
      let target = changed ? null : threadId;
      if (!target) {
        const created = await octopThreadsApi.create(agent, {
          rebind: false,
          signal,
        });
        assertActive(signal);
        target = created.thread_id;
      }
      ownedSessions.current.add(target);
      setThreadId(target);
      stickToBottom.current = true;
      chat.sendMessage(
        text,
        "",
        agent,
        attachments,
        target,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        mode,
        undefined,
        undefined,
        undefined,
        undefined,
        !threadId || changed ? selected?.id ?? "" : starters.capsuleId,
      );
      setDraft("");
      setFiles([]);
    });
  }

  function newChat() {
    if (busy) return;
    // Streams remain in their chatStore sessions when the visible thread changes.
    starters.reset();
    setOffset(0);
    setThreadId(null);
    setDraft("");
    setFiles([]);
    setNotice("");
    setSheet(null);
    navigate("/");
  }

  function showHistory() {
    setSheet("history");
    if (!user) {
      setNotice(t("embedded.guestHistory"));
      return;
    }
    void withIdentity(
      async (signal, changed) => {
        const agent = await resolveAgent(signal, changed);
        const rows = await octopThreadsApi.list(agent);
        assertActive(signal);
        setHistory(rows.filter((row) => row.owned !== false));
      },
      { allowStreaming: true },
    );
  }

  function openThread(id: string) {
    void withIdentity(
      async (signal, changed) => {
        if (changed) {
          setSheet(null);
          return;
        }
        assertActive(signal);
        ownedSessions.current.add(id);
        setThreadId(id);
        setSheet(null);
        stickToBottom.current = true;
      },
      { allowStreaming: true },
    );
  }

  return (
    <CurrentUserProvider user={user} setUser={setUser}>
      <div className={styles.page}>
        {!home && (
          <section className={styles.businessShell}>
            <header className={styles.header}>
              <button
                type="button"
                aria-label={t("embedded.home")}
                onClick={() => navigate("/")}
              >
                <ArrowLeft size={21} />
              </button>
              <strong>MediaBuddy</strong>
              <button
                type="button"
                aria-label={t("embedded.newChat")}
                disabled={busy}
                onClick={newChat}
              >
                <SquarePlus size={22} />
              </button>
            </header>
            <main className={styles.businessContent}>
              {user && businessAuthorized ? (
                <Suspense fallback={<PageLoading />}>
                  <EmbeddedRoutes key={user.id} />
                </Suspense>
              ) : (
                <div className={styles.loginGate}>
                  <p role="status">{notice || t("embedded.loginRequired")}</p>
                  <button
                    type="button"
                    onClick={() =>
                      busy
                        ? operation.current?.abort()
                        : enterPage.current(false)
                    }
                  >
                    {t(busy ? "embedded.cancel" : "embedded.loginContinue")}
                  </button>
                </div>
              )}
            </main>
          </section>
        )}
        <div
          className={styles.shell}
          style={home ? undefined : { display: "none" }}
        >
          <header className={styles.header}>
            <div>
              <button
                type="button"
                aria-label={t("embedded.back")}
                disabled={busy}
                onClick={() => {
                  if (threadId) newChat();
                  else window.history.back();
                }}
              >
                <ArrowLeft size={21} />
              </button>
              <button
                type="button"
                aria-label={t("embedded.history")}
                disabled={busy}
                onClick={showHistory}
              >
                <Clock3 size={21} />
              </button>
            </div>
            <strong>MediaBuddy</strong>
            <div>
              {menus?.h5.menu_visible && (
                <button
                  type="button"
                  aria-label={t("embedded.features")}
                  disabled={busy}
                  onClick={() => setSheet("features")}
                >
                  <Menu size={21} />
                </button>
              )}
              <button
                type="button"
                aria-label={t("embedded.newChat")}
                disabled={busy}
                onClick={newChat}
              >
                <SquarePlus size={22} />
              </button>
            </div>
          </header>
          <main
            ref={scrollArea}
            className={styles.main}
            onScroll={(e) => {
              const el = e.currentTarget;
              stickToBottom.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 100;
            }}
          >
            {!threadId ? (
              <>
                <div className={styles.hero}>
                  <div className={styles.brandMark}>
                    M<span>✦</span>
                  </div>
                  <h1>
                    {config
                      ? label(config.title, config.title_en)
                      : "MediaBuddy"}
                  </h1>
                  <p>
                    {config
                      ? label(config.subtitle, config.subtitle_en)
                      : t("embedded.subtitle")}
                  </p>
                </div>
                <div
                  className={styles.tabs}
                  role="group"
                  aria-label={t("embedded.categories")}
                >
                  {config?.modes.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      aria-pressed={starters.mode?.id === item.id}
                      className={
                        starters.mode?.id === item.id ? styles.active : ""
                      }
                      onClick={() => {
                        starters.selectMode(item.id);
                        setOffset(0);
                      }}
                    >
                      <span aria-hidden="true">{item.icon}</span>
                      <span>{label(item.name, item.name_en)}</span>
                    </button>
                  ))}
                </div>
                {starters.error && (
                  <div role="alert">
                    {starters.error}
                    <button type="button" onClick={starters.reload}>
                      {t("embedded.retry")}
                    </button>
                  </div>
                )}
                <div className={styles.skills}>
                  {starters.displayMode?.capsules.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      aria-pressed={selected?.id === item.id}
                      className={
                        selected?.id === item.id ? styles.selected : ""
                      }
                      onClick={() => {
                        starters.selectCapsule(
                          selected?.id === item.id ? "" : item.id,
                        );
                        setOffset(0);
                      }}
                    >
                      <StarterIcon {...item} /> {label(item.name, item.name_en)}
                    </button>
                  ))}
                </div>
                {suggestions.length > 0 && (
                  <div className={styles.section}>
                    <span>{t("embedded.try")}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setOffset((offset + 1) % suggestions.length)
                      }
                    >
                      <RefreshCw size={14} />
                      {t("embedded.shuffle")}
                    </button>
                  </div>
                )}
                <div className={styles.tasks}>
                  {suggestions.map((_, i) => {
                    const item = suggestions[(i + offset) % suggestions.length];
                    return (
                      <button
                        type="button"
                        key={item.id}
                        disabled={busy}
                        onClick={() => {
                          setDraft(item.prompt);
                          input.current?.focus();
                        }}
                      >
                        <span>{item.title}</span>
                        <ArrowUpRight size={17} />
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className={styles.messages}>
                {chat.historyHasMore && (
                  <button
                    type="button"
                    disabled={chat.historyLoadingMore}
                    onClick={() => void chat.loadMoreHistory()}
                  >
                    {t("embedded.more")}
                  </button>
                )}
                {chat.historyError && (
                  <button
                    type="button"
                    onClick={() => void chat.retryHistory()}
                  >
                    {t("embedded.retry")}
                  </button>
                )}
                <EmbeddedMessages
                  agentId={agentId}
                  messages={chat.messages}
                  onDecision={(decisions, policy, pendingId) => {
                    void withIdentity(
                      async (_signal, changed) => {
                        if (!changed)
                          chat.resumeHitl(
                            decisions,
                            undefined,
                            undefined,
                            policy,
                            pendingId,
                          );
                      },
                      { allowStreaming: true },
                    );
                  }}
                />
                {chat.isStreaming && (
                  <p className={styles.working} role="status">
                    {t("embedded.working")}
                  </p>
                )}
              </div>
            )}
          </main>
          <footer className={styles.footer}>
            {notice && (
              <p className={styles.notice} role="alert">
                {notice}
              </p>
            )}
            <form
              className={styles.composer}
              onSubmit={(e) => {
                e.preventDefault();
                send();
              }}
            >
              {files.length > 0 && (
                <div className={styles.files}>
                  {files.map((file, i) => (
                    <span key={i}>
                      {file.name}
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`${t("embedded.removeFile")} ${file.name}`}
                        onClick={() =>
                          setFiles(files.filter((_, n) => n !== i))
                        }
                      >
                        <X size={13} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <label htmlFor="embedded-message" className={styles.srOnly}>
                {t("embedded.input")}
              </label>
              <textarea
                id="embedded-message"
                ref={input}
                rows={2}
                value={draft}
                disabled={busy}
                placeholder={t("embedded.placeholder")}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !isImeComposing(e)) {
                    e.preventDefault();
                    send();
                  }
                }}
              />
              <div className={styles.toolbar}>
                <button
                  type="button"
                  aria-label={t("embedded.attach")}
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                >
                  <Plus size={23} />
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    setFiles((previous) =>
                      [...previous, ...Array.from(e.target.files || [])].slice(
                        0,
                        10,
                      ),
                    );
                    e.target.value = "";
                  }}
                />
                <label className={styles.srOnly} htmlFor="embedded-mode">
                  {t("embedded.mode")}
                </label>
                <select
                  id="embedded-mode"
                  value={mode}
                  disabled={busy}
                  onChange={(e) => setMode(e.target.value as typeof mode)}
                >
                  <option value="auto">{t("embedded.auto")}</option>
                  <option value="disabled">{t("embedded.fast")}</option>
                  <option value="enabled">{t("embedded.deep")}</option>
                </select>
                {chat.isStreaming || busy ? (
                  <button
                    type="button"
                    className={styles.send}
                    aria-label={t(
                      chat.isStreaming ? "embedded.stop" : "embedded.cancel",
                    )}
                    onClick={() => {
                      if (chat.isStreaming) chat.cancelStream();
                      else operation.current?.abort();
                    }}
                  >
                    <Square size={16} />
                  </button>
                ) : (
                  <button
                    type="submit"
                    className={styles.send}
                    aria-label={t("embedded.send")}
                    disabled={busy || (!draft.trim() && !files.length)}
                  >
                    <ArrowUp size={22} />
                  </button>
                )}
              </div>
            </form>
            <p className={styles.disclaimer}>{t("embedded.disclaimer")}</p>
          </footer>
        </div>
        <Drawer
          placement="bottom"
          open={sheet !== null}
          onClose={() => setSheet(null)}
          height="auto"
          title={t(
            sheet === "features" ? "embedded.features" : "embedded.history",
          )}
          styles={{ body: { maxHeight: "60dvh", overflowY: "auto" } }}
        >
          <div className={styles.sheet}>
            {sheet === "features" ? (
              <EmbeddedNavigation
                user={user}
                config={menus?.h5}
                disabled={busy}
                onNavigate={(path) => {
                  setSheet(null);
                  if (path === "/chat") newChat();
                  else navigate(path);
                }}
              />
            ) : history.length ? (
              history.map((item) => (
                <button
                  type="button"
                  key={item.thread_id}
                  disabled={busy}
                  onClick={() => openThread(item.thread_id)}
                >
                  {item.title || t("embedded.newChat")}
                </button>
              ))
            ) : (
              <p>
                {t(
                  identity.current
                    ? "embedded.noHistory"
                    : "embedded.guestHistory",
                )}
              </p>
            )}
          </div>
        </Drawer>
        {challenge && (
          <MfaVerification
            challenge={challenge}
            onCancel={() => operation.current?.abort()}
            onComplete={(result) => mfaResolve.current?.(result)}
          />
        )}
      </div>
    </CurrentUserProvider>
  );
}
import StarterIcon from "@/components/StarterIcon";
