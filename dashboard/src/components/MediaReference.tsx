import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Alert, Modal, Spin } from "antd";
import { projectLibraryApi } from "../api/modules/projectLibrary";
import { readPassage } from "../api/modules/drafts";
import { referenceSources } from "../api/modules/referenceSources";
import { ReferencePicker } from "./ReferencePicker";
import {
  Flame,
  Newspaper,
  X,
  FileText,
  Paperclip,
  ChevronDown,
} from "lucide-react";
import {
  claimMediaReference,
  type MediaSnapshot,
} from "../api/modules/mediaReferences";
import {
  withReference,
  maxReferenceBytes,
  maxReferences,
  referenceKey,
} from "../utils/mediaReference";
import styles from "./MediaReference.module.less";

function CurrentDocument({ snapshot }: { snapshot: MediaSnapshot }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [doc, setDoc] = useState<{
    title: string;
    content: string;
    truncated: boolean;
  }>();
  const [failed, setFailed] = useState(false);
  const id = snapshot.sourceId;
  const project =
    snapshot.kind === "project" && id?.startsWith("project-library:");
  useEffect(() => {
    if (!open || !id) return;
    const ctrl = new AbortController();
    const [, projectId, itemId] = id.split(":");
    const revision = snapshot.pinnedVersion || snapshot.revisionId;
    const load =
      revision || snapshot.offset !== undefined
        ? readPassage(
            project ? itemId : id,
            project ? projectId : null,
            revision || "",
            snapshot.offset ?? 0,
          )
        : project
        ? projectLibraryApi.reference(projectId, itemId, ctrl.signal)
        : referenceSources.document(id, undefined, ctrl.signal);
    void load
      .then((result) => {
        if (!ctrl.signal.aborted) setDoc(result);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [
    id,
    open,
    project,
    snapshot.offset,
    snapshot.revisionId,
    snapshot.pinnedVersion,
  ]);
  if (!id || (!project && snapshot.kind !== "library")) return null;
  return (
    <>
      <button
        type="button"
        title={t("projectLibrary.historyHint")}
        onClick={() => {
          setDoc(undefined);
          setFailed(false);
          setOpen(true);
        }}
      >
        {snapshot.revisionId || snapshot.pinnedVersion
          ? t("revision.original")
          : t("projectLibrary.latest")}
      </button>
      {open && (
        <Modal
          open
          title={doc?.title ?? snapshot.title}
          footer={null}
          onCancel={() => setOpen(false)}
        >
          {failed ? (
            <Alert type="error" message={t("mediaReference.failed")} />
          ) : doc ? (
            <>
              {snapshot.paragraph ? (
                <p>{t("revision.line", { n: snapshot.paragraph })}</p>
              ) : (
                <p>{t("projectLibrary.historyHint")}</p>
              )}
              {doc.truncated && <strong>{t("mediaReference.excerpt")}</strong>}
              <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {doc.content}
              </div>
            </>
          ) : (
            <Spin />
          )}
        </Modal>
      )}
    </>
  );
}

export function ReferenceCard({
  snapshot,
  onRemove,
  disabled,
}: {
  snapshot: MediaSnapshot;
  onRemove?: () => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const Icon =
    snapshot.kind === "hotspot"
      ? Flame
      : snapshot.kind === "news"
      ? Newspaper
      : FileText;
  const entries = Object.entries(snapshot.fields);
  return (
    <section className={styles.card}>
      <details>
        <summary title={t("mediaReference.details")}>
          <Icon size={15} />
          <span>{t("mediaReference." + snapshot.kind)}</span>
          <strong title={snapshot.title}>{snapshot.title}</strong>
          <ChevronDown aria-label={t("mediaReference.details")} size={15} />
        </summary>
        <dl>
          {entries.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {onRemove ? (
          (snapshot.kind === "library" ||
            snapshot.sourceId?.startsWith("project-library:")) && (
            <small>{t("projectLibrary.refreshHint")}</small>
          )
        ) : (
          <CurrentDocument snapshot={snapshot} />
        )}
      </details>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          disabled={disabled}
          aria-label={t("mediaReference.remove")}
        >
          <X size={15} />
        </button>
      )}
    </section>
  );
}

export function useMediaReference(
  userId: number | undefined,
  prefill: (prompt: string) => void,
  disabled = false,
  login?: () => void,
  scope = "",
  project?: { id: string; name: string },
) {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const translate = useRef(t);
  translate.current = t;
  const id = new URLSearchParams(location.hash.slice(1)).get("media-reference");
  const [loaded, setLoaded] = useState<{
    id: string;
    userId: number;
    snapshot: MediaSnapshot;
  } | null>(null);
  const incoming = location.state?.librarySources as
    | {
        userId: number;
        sources: {
          id: string;
          name: string;
          projectId?: string | null;
          pinnedVersion?: string;
          offset?: number;
        }[];
      }
    | undefined;
  const pendingSources = useRef(incoming);
  const [extra, setExtra] = useState<MediaSnapshot[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setExtra([]);
    setOpen(false);
    setAllowWeb(false);
  }, [userId, scope]);
  useEffect(() => {
    // Chat navigation consumes newChat by clearing route state on mount.
    // Keep staged references until the conversation or account changes.
    if (incoming) pendingSources.current = incoming;
    const pending = pendingSources.current;
    if (!pending || !userId) return;
    pendingSources.current = undefined;
    setExtra(
      pending.userId === userId
        ? pending.sources.map(
            ({ id, name, projectId, pinnedVersion, offset }) => ({
              pinnedVersion,
              offset,
              kind: projectId ? "project" : "library",
              sourceId: projectId
                ? "project-library:" + projectId + ":" + id
                : id,
              title: name,
              fields: { [translate.current("mediaReference.source")]: name },
            }),
          )
        : [],
    );
  }, [userId, incoming]);
  const [failed, setFailed] = useState(false);
  const [allowWeb, setAllowWeb] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const snapshot =
    loaded && loaded.id === id && loaded.userId === userId
      ? loaded.snapshot
      : null;
  useEffect(() => {
    setAllowWeb(false);
    setFailed(false);
    setLoaded(null);
    if (!id || !userId) return;
    const ctrl = new AbortController();
    async function load(key: string, owner: number) {
      try {
        const data = await claimMediaReference(key, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setLoaded({ id: key, userId: owner, snapshot: data });
        prefill(
          translate.current("mediaReference." + data.kind + "Prompt", {
            title: data.title,
          }),
        );
      } catch {
        if (!ctrl.signal.aborted) setFailed(true);
      }
    }
    void load(id, userId);
    return () => ctrl.abort();
  }, [id, userId, attempt, prefill]);
  const clearProof = useCallback(() => {
    if (!id) return;
    try {
      sessionStorage.removeItem("mediabuddy.reference." + id);
    } catch {
      /* storage unavailable */
    }
  }, [id]);
  function detach() {
    if (!id) return;
    const params = new URLSearchParams(location.hash.slice(1));
    params.delete("media-reference");
    navigate(
      {
        pathname: location.pathname,
        search: location.search,
        hash: params.toString(),
      },
      { replace: true, state: location.state },
    );
  }
  const items = snapshot ? [snapshot, ...extra] : extra;
  const blocked = Boolean(id && !snapshot);
  function remove() {
    reset();
    detach();
  }
  const reset = useCallback(() => {
    setLoaded(null);
    setExtra([]);
    setAllowWeb(false);
    setOpen(false);
    clearProof();
  }, [clearProof]);
  function add(item: MediaSnapshot) {
    if (items.some((s) => referenceKey(s) === referenceKey(item)))
      return "duplicate";
    if (
      items.length >= maxReferences ||
      new TextEncoder().encode(JSON.stringify([...items, item])).length >
        maxReferenceBytes
    )
      return "limit";
    if (!items.length) setAllowWeb(false);
    setExtra([...extra, item]);
    return "";
  }
  const renderPicker = (showShortcut: boolean) =>
    !showShortcut && !items.length && !open ? null : (
      <div className={styles.actions}>
        {showShortcut && (
          <button
            type="button"
            disabled={disabled || blocked}
            onClick={() => (userId ? setOpen(true) : login?.())}
          >
            <Paperclip size={14} />
            {t("mediaReference.pick")}
          </button>
        )}
        {items.length > 1 && (
          <>
            <button
              type="button"
              disabled={disabled}
              onClick={() => prefill(t("mediaReference.comparePrompt"))}
            >
              {t("mediaReference.compare")}
            </button>
            <button type="button" disabled={disabled} onClick={remove}>
              {t("mediaReference.clear")}
            </button>
          </>
        )}
        {items.length === 1 &&
          ["review", "dubbing"].includes(items[0].kind) && (
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                prefill(
                  t("mediaReference." + items[0].kind + "Prompt", {
                    title: items[0].title,
                  }),
                )
              }
            >
              {t("mediaReference.usePrompt")}
            </button>
          )}
        {items.length > 0 && (
          <label>
            <input
              type="checkbox"
              checked={allowWeb}
              disabled={disabled}
              onChange={(e) => setAllowWeb(e.target.checked)}
            />
            {t("mediaReference.web")}
          </label>
        )}
        {open && userId && (
          <ReferencePicker
            key={userId}
            projectScope={project}
            add={add}
            count={items.length}
            close={() => setOpen(false)}
          />
        )}
      </div>
    );
  const card = blocked ? (
    <div className={styles.card} role="status">
      {failed ? (
        t("mediaReference.expired")
      ) : !userId && login ? (
        <button type="button" disabled={disabled} onClick={login}>
          {t("mediaReference.login")}
        </button>
      ) : (
        t("mediaReference.loading")
      )}
      {failed && (
        <button type="button" onClick={() => setAttempt((n) => n + 1)}>
          {t("common.retry")}
        </button>
      )}
      <button type="button" disabled={disabled} onClick={remove}>
        {t("mediaReference.remove")}
      </button>
    </div>
  ) : items.length ? (
    <div className={styles.selected}>
      {items.map((item) => (
        <ReferenceCard
          key={referenceKey(item)}
          snapshot={item}
          disabled={disabled}
          onRemove={() => {
            if (item === snapshot) {
              setLoaded(null);
              clearProof();
              detach();
            } else setExtra(extra.filter((x) => x !== item));
          }}
        />
      ))}
    </div>
  ) : null;
  return {
    renderPicker,
    openPicker: () => setOpen(true),
    add,
    card,
    remove,
    reset,
    blocked,
    format: (text: string) =>
      items.length ? withReference(text, items, allowWeb) : text,
  };
}
