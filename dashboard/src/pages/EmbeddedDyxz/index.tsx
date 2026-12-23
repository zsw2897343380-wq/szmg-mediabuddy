import { useMediaReference } from "../../components/MediaReference";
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
import { request, UNAUTHORIZED_EVENT } from "../../api/request";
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
import { CLIENT_MENUS_CHANGED } from "../../api/modules/clientMenus";
import { useClientMenus } from "../../hooks/useClientMenus";
import styles from "./index.module.less";

type Identity = {
  uid: string;
  token: string;
  expiresAt: number;
  guest?: boolean;
};
import { insertSkillSlash } from "../Chat/utils/skillSlash";
import type { CatalogItem } from "./SharedCatalog";
import { publishedExpertsApi } from "../../api/modules/publishedExperts";
import { sharedSkillsApi } from "../../api/modules/sharedSkills";
import { octopAgentsApi } from "../../api/modules/octopAgents";
const SharedCatalog = lazy(() => import("./SharedCatalog"));
const EmbeddedRoutes = lazy(() => import("./EmbeddedRoutes"));

function refreshPublishedMenus() {
  window.dispatchEvent(new Event(CLIENT_MENUS_CHANGED));
}

export default function EmbeddedDyxz() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const home = location.pathname === "/";
  const [user, setUser] = useState<OctopUser | null>(null);
  const [offset, setOffset] = useState(0);
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<"auto" | "disabled" | "enabled">("auto");
  const [agentId, setAgentId] = useState<string | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [entryError, setEntryError] = useState("");
  const [notice, setNotice] = useState("");
  const menus = useClientMenus();
  const [expertName, setExpertName] = useState("");
  const route = location.pathname.replace(/\/+$/, "").toLowerCase();
  const kind =
    route === "/experts"
      ? "experts"
      : route === "/skills" ||
        route === "/skill-packages" ||
        route === "/personalization/skills"
      ? "skills"
      : null;
  const surface = menus?.h5;
  const resource = route === "/connectors" ? "connectors" : kind;
  const allowed =
    surface?.menu_visible &&
    surface.items.some(
      (item) =>
        item.key === resource &&
        item.enabled &&
        (!item.group ||
          surface.groups.some(
            (group) => group.id === item.group && group.enabled,
          )),
    );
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
  const reference = useMediaReference(
    user?.id,
    setDraft,
    busy,
    () => void withIdentity(async () => {}),
    threadId ?? "",
  );
  useEffect(() => {
    if (!home || !location.hash) return;
    const params = new URLSearchParams(location.hash.slice(1));
    const key = params.has("hotspot-analysis")
      ? "hotspot-analysis"
      : "news-analysis";
    if (!params.has(key)) return;

    const title = params.get(key)?.trim().slice(0, 300);
    if (title) {
      setDraft(
        key === "hotspot-analysis"
          ? `请分析热点事件「${title}」的传播趋势，并提供选题建议。`
          : `请汇总并分析这条资讯，提炼新闻要点及可延伸的选题：${title}。`,
      );
      input.current?.focus({ preventScroll: true });
    }
    params.delete("hotspot-analysis");
    params.delete("news-analysis");
    const hash = params.toString();
    navigate(
      {
        pathname: location.pathname,
        search: location.search,
        hash: hash ? `#${hash}` : "",
      },
      { replace: true },
    );
  }, [home, location.hash, location.pathname, location.search, navigate]);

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

  const starters = useChatStarters(
    `${agentId ?? ""}/${threadId ?? ""}`,
    user?.username ?? null,
    !threadId,
  );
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
    setExpertName("");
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
    const previous = identity.current;
    let credential: { uid: string; token: string };
    try {
      credential = await nativeCredential(signal, { silent });
    } catch (error) {
      if (!(error instanceof NativeLoginError) || error.reason !== "outside")
        throw error;
      assertActive(signal);
      const changed = !!previous && !previous.guest;
      if (changed) clearConversation();
      if (
        !previous?.guest ||
        previous.expiresAt <= Date.now() + 30000 ||
        !getEmbeddedToken()
      ) {
        setEmbeddedToken("");
        const session = await dyxzApi.guest(signal);
        assertActive(signal);
        setEmbeddedToken(session.access_token);
        identity.current = {
          guest: true,
          uid: "",
          token: "",
          expiresAt: Date.now() + session.expires_in * 1000,
        };
      }
      const me = await embeddedDyxzApi.session(signal);
      assertActive(signal);
      setUser(me);
      return changed;
    }
    assertActive(signal);
    const clearChangedAccount = () => {
      if (!previous || previous.uid === credential.uid) return false;
      clearConversation();
      setUser(null);
      setEmbeddedToken("");
      if (!silent) setNotice(t("embedded.accountChanged"));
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
      setEntryError("");
      silentOperation.current = null;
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
    // A fresh exchange can change employee visibility even for the same account.
    if (previous?.uid === credential.uid) starters.reload();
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
    let verified = false;
    try {
      const changed = await authenticate(controller.signal, options.silent);
      assertActive(controller.signal);
      setEntryError("");
      verified = true;
      await action(controller.signal, changed);
    } catch (error) {
      if (operation.current !== controller) return;
      if (!verified && !controller.signal.aborted) setUser(null);
      if (
        !verified &&
        error instanceof NativeLoginError &&
        error.reason === "signedOut"
      ) {
        identity.current = null;
        setEmbeddedToken("");
        clearConversation();
        setDraft("");
        setFiles([]);
        setSheet(null);
        setNotice("");
        setEntryError(t("embedded.signedOut"));
        return;
      }
      if (options.silent) {
        setEmbeddedToken("");
        setEntryError(apiErrorMessage(error, t("embedded.failed"), t));
        return;
      }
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

  // Verify at the H5 entry. All routes share this user and the in-memory
  // embedded token; changing pages must not restart authentication.
  const enterPage = useRef<() => void>(() => {});
  enterPage.current = () => {
    void withIdentity(async () => {}, { silent: true, allowStreaming: true });
  };
  useEffect(() => {
    enterPage.current();
    return () => {
      operation.current?.abort();
      operation.current = null;
      setBusy(false);
    };
  }, []);

  // The native app can sign in or switch accounts while this WebView is hidden.
  useEffect(() => {
    const resume = () => {
      if (document.visibilityState !== "visible") return;
      refreshPublishedMenus();
      if (operation.current) return;
      setUser(null);
      enterPage.current();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", refreshPublishedMenus);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", refreshPublishedMenus);
    };
  }, []);

  useEffect(() => {
    const expired = () => {
      setUser(null);
      setEmbeddedToken("");
      setNotice("");
      enterPage.current();
    };
    window.addEventListener(UNAUTHORIZED_EVENT, expired);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, expired);
  }, []);

  function send() {
    const text = draft.trim();
    if (reference.blocked || (!text && !files.length)) return;
    void withIdentity(async (signal, changed) => {
      if (changed && selected) {
        starters.reset();
        setOffset(0);
        setDraft("");
        reference.remove();
        return;
      }
      if (changed && reference.card) {
        reference.remove();
        setDraft("");
        return;
      }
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
        reference.format(text),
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
      reference.remove();
      setDraft("");
      setFiles([]);
    });
  }

  function newChat() {
    if (busy) return;
    reference.reset();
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

  function useItem(item: CatalogItem) {
    void withIdentity(async (signal, changed) => {
      if (changed) {
        navigate("/");
        return;
      }
      let target: string;
      if ("id" in item) {
        const agents = await request<
          Array<{
            agent_id: string;
            user_id: number;
            published_expert_id?: string;
          }>
        >("/agents", { signal });
        const existing = agents.find(
          (a) => a.user_id === user?.id && a.published_expert_id === item.id,
        );
        target =
          existing?.agent_id ??
          (await publishedExpertsApi.install(item.id, { name: item.name }))
            .agent_id;
      } else target = await resolveAgent(signal, false);
      const status = () =>
        request<{ state: string }>(`/agents/${encodeURIComponent(target)}`, {
          signal,
          cache: "no-store",
        });
      let row = await status();
      if (row.state === "stopped" || row.state === "failed") {
        await octopAgentsApi.setRunning(target, true);
        row = await status();
      }
      for (let n = 0; n < 40 && row.state === "starting"; n++) {
        await new Promise((resolve) => window.setTimeout(resolve, 350));
        row = await status();
      }
      if (row.state !== "running") {
        setNotice(t("embedded.notReady"));
        return;
      }
      if (!("id" in item)) {
        const installed = await sharedSkillsApi.listAgentSkills(target);
        assertActive(signal);
        const skill = installed.find(
          (skill) => (skill.slug ?? skill.name) === item.slug,
        );
        if (skill?.enabled === false) {
          setNotice(t("embedded.disabledSkill"));
          return;
        }
        if (!skill) await sharedSkillsApi.install(target, item.slug);
      }
      assertActive(signal);
      newChat();
      setHistory([]);
      setAgentId(target);
      if ("id" in item) setExpertName(item.name);
      else setDraft(insertSkillSlash("", item.slug));
    });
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
        if (reference.card) {
          reference.remove();
          setDraft("");
        }
        ownedSessions.current.add(id);
        setThreadId(id);
        setSheet(null);
        stickToBottom.current = true;
      },
      { allowStreaming: true },
    );
  }

  if (entryError && !user && !challenge)
    return (
      <p role="alert" className={styles.notice}>
        {entryError}
      </p>
    );

  const menuButton = menus?.h5.menu_visible && (
    <button
      type="button"
      aria-label={t("embedded.features")}
      disabled={busy}
      onClick={() => {
        refreshPublishedMenus();
        setSheet("features");
      }}
    >
      <Menu size={21} />
    </button>
  );
  return (
    <CurrentUserProvider user={user} setUser={setUser}>
      <div
        className={styles.page}
        data-checking={(!user && !notice && !challenge) || undefined}
      >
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
              <div>
                {menuButton}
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
            {notice && (
              <p role="alert" className={styles.notice}>
                {notice}
              </p>
            )}
            <main className={styles.businessContent}>
              {user && (
                <Suspense fallback={<PageLoading />}>
                  {resource ? (
                    !menus ? (
                      <PageLoading />
                    ) : allowed && kind ? (
                      <SharedCatalog
                        surface={menus.h5}
                        agentId={agentId}
                        key={user.id + kind}
                        kind={kind}
                        busy={busy || chat.isStreaming}
                        onUse={useItem}
                      />
                    ) : allowed ? (
                      <EmbeddedRoutes key={user.id} publishedConnectors />
                    ) : (
                      <p className={styles.notice}>
                        {t("embedded.unavailable")}
                      </p>
                    )
                  ) : (
                    <EmbeddedRoutes key={user.id} />
                  )}
                </Suspense>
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
              {menuButton}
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
          {expertName && (
            <div className={styles.currentExpert}>
              {expertName}
              <button
                disabled={busy}
                onClick={() => {
                  newChat();
                  setAgentId(null);
                  setExpertName("");
                  setHistory([]);
                }}
                aria-label={t("embedded.resetAgent")}
              >
                <X size={18} />
              </button>
            </div>
          )}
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
                {Boolean(config?.modes.length) && (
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
                )}
                {starters.error && (
                  <div role="alert">
                    {starters.error}
                    <button type="button" onClick={starters.reload}>
                      {t("embedded.retry")}
                    </button>
                  </div>
                )}
                {starters.displayMode && (
                  <div className={styles.skills}>
                    {starters.displayMode?.capsules.map((item) => (
                      <StarterCapsuleTrigger
                        key={item.id}
                        capsule={item}
                        label={label(item.name, item.name_en)}
                        selected={selected?.id === item.id}
                        embedded
                        className={
                          selected?.id === item.id ? styles.selected : ""
                        }
                        onSelect={() => {
                          starters.selectCapsule(
                            selected?.id === item.id ? "" : item.id,
                          );
                          setOffset(0);
                        }}
                      />
                    ))}
                  </div>
                )}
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
              {reference.card}
              {reference.renderPicker(false)}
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
                    disabled={
                      busy ||
                      reference.blocked ||
                      (!draft.trim() && !files.length)
                    }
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
          open={
            sheet === "history" ||
            (sheet === "features" && !!surface?.menu_visible)
          }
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
                disabled={busy || !user}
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
import StarterCapsuleTrigger from "@/components/StarterCapsuleTrigger";
