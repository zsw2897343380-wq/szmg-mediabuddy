import { useEffect, useRef, useState } from "react";
import { Input, Modal } from "antd";
import { useTranslation } from "react-i18next";
import { Folder, FileText, Plus, Check, ChevronLeft } from "lucide-react";
import { libraryApi, type LibraryView } from "../api/modules/library";
import { projectLibraryApi } from "../api/modules/projectLibrary";
import { projectPlansApi, type ProjectPlan } from "../api/modules/projectPlans";
import { referenceSources } from "../api/modules/referenceSources";
import {
  claimMediaReference,
  prepareMediaSession,
  type MediaSnapshot,
} from "../api/modules/mediaReferences";
import styles from "./MediaReference.module.less";

import { referenceCatalog } from "../utils/referenceCatalog";

type Kind = MediaSnapshot["kind"];
type Entry = {
  id: string;
  name: string;
  folder?: boolean;
  bound?: boolean;
  plan?: ProjectPlan;
};
type Props = {
  add: (s: MediaSnapshot) => string;
  close: () => void;
  count: number;
  projectScope?: { id: string; name: string };
};

export function ReferencePicker({ add, close, count, projectScope }: Props) {
  const { t } = useTranslation();
  const label = (key: string) => t("mediaReference." + key);
  const sharedTitle = t("projectLibrary.title");
  const [kind, setKind] = useState<Kind>("library");
  const [view, setView] = useState<LibraryView>(
    projectScope ? "recent" : "mine",
  );
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);
  const [stack, setStack] = useState<Entry[]>([]);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Entry[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [added, setAdded] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const [project] = stack;
  const folder = stack[stack.length - 1];
  const media = referenceCatalog[kind];
  const [mediaReady, setMediaReady] = useState(false);
  const active = useRef<AbortController | null>(null);
  const commit = useRef(add);
  commit.current = add;

  useEffect(() => {
    const ctrl = new AbortController();
    const signal = ctrl.signal;
    active.current = ctrl;
    setRows([]);
    setError("");
    setAdded("");
    setLoading(true);
    setMore(false);
    setBusy(false);
    async function load(): Promise<Entry[]> {
      if (media) {
        if (!mediaReady) {
          await prepareMediaSession();
          if (!signal.aborted) setMediaReady(true);
        }
        return [];
      }
      setMediaReady(false);
      if (kind === "library") {
        const result = await libraryApi.list(
          {
            parent_id: folder?.id,
            q: q || undefined,
            sort: !folder && view === "recent" ? "accessed" : undefined,
            view: folder ? "mine" : view,
            limit: 30,
            offset: (page - 1) * 30,
          },
          signal,
        );
        if (!signal.aborted) setMore(result.total > page * 30);
        return result.items.map((r) => ({
          id: r.id,
          name: r.name,
          folder: r.kind === "folder",
        }));
      }
      if (!project)
        return (await referenceSources.projects(signal)).map((p) => ({
          id: p.agent_id,
          name: p.name,
          folder: true,
        }));
      if (kind === "plan") {
        const result = await projectPlansApi.list(project.id, "", page, signal);
        if (!signal.aborted) setMore(result.total > page * 30);
        return result.items.map((p) => ({
          id: p.id,
          name: p.title,
          plan: p,
        }));
      }
      if (folder.bound) {
        const result = await projectLibraryApi.list(
          project.id,
          stack.length > 2 ? folder.id : undefined,
          signal,
        );
        return result.items.map((item) => ({
          id: item.id,
          name: item.name,
          folder: item.kind === "folder",
          bound: true,
        }));
      }
      const shared = {
        id: "",
        name: sharedTitle,
        folder: true,
        bound: true,
      };
      const result = await libraryApi
        .artifacts(project.id, stack.length > 1 ? folder.id : ".", signal)
        .catch((error) => {
          if (
            stack.length === 1 &&
            (error.status === 403 ||
              error.status === 409 ||
              error.status === 404)
          )
            return { items: [] };
          throw error;
        });
      const files = result.items.map((r) => ({
        id: r.path,
        name: r.name,
        folder: r.is_dir,
      }));
      return stack.length === 1 ? [shared, ...files] : files;
    }
    void load()
      .then((result) => {
        if (!signal.aborted) setRows(result);
      })
      .catch(() => {
        if (!signal.aborted) setError("failed");
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [
    kind,
    view,
    stack,
    page,
    media,
    mediaReady,
    project,
    folder,
    q,
    sharedTitle,
  ]);

  async function select(load: (signal: AbortSignal) => Promise<MediaSnapshot>) {
    const signal = active.current?.signal;
    if (!signal || signal.aborted || busy) return;
    setBusy(true);
    setAdded("");
    setError("");
    try {
      const item = await load(signal);
      if (signal.aborted) return;
      const reason = commit.current(item);
      if (reason) setError(reason);
      else setAdded(item.title);
    } catch {
      if (!signal.aborted) setError("failed");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    if (!media) return;
    function receive(event: MessageEvent) {
      if (
        event.origin !== window.location.origin ||
        !frame.current ||
        event.source !== frame.current.contentWindow ||
        event.data?.type !== "octop.reference"
      )
        return;
      const id = event.data.id;
      if (typeof id !== "string" || !/^[-_a-zA-Z0-9]{32}$/.test(id)) return;
      void select(async (signal) => {
        try {
          return await claimMediaReference(id, signal);
        } finally {
          sessionStorage.removeItem("mediabuddy.reference." + id);
        }
      });
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  });

  function choose(entry: Entry) {
    if (entry.folder) {
      setSearch("");
      setQ("");
      setStack([...stack, entry]);
      setPage(1);
      return;
    }
    void select(async (signal) => {
      if (entry.plan) {
        const plan = entry.plan;
        return {
          kind: "plan",
          sourceId: project.id + "/" + plan.id,
          title: plan.title,
          fields: {
            [label("source")]: project.name,
            [label("status")]: plan.status,
            [label("content")]: plan.description,
          },
        };
      }
      const local = kind === "library";
      const doc = entry.bound
        ? await projectLibraryApi.reference(project.id, entry.id, signal)
        : await referenceSources.document(
            local ? entry.id : project.id,
            local ? undefined : entry.id,
            signal,
          );
      return {
        kind,
        sourceId: entry.bound
          ? `project-library:${project.id}:${entry.id}`
          : local
          ? entry.id
          : project.id + "/" + entry.id,
        title: doc.title,
        fields: {
          [label("source")]: local
            ? [label(view), ...stack.map((s) => s.name)].join(" / ")
            : project.name + " / " + (entry.bound ? entry.name : entry.id),
          [label(doc.truncated ? "excerpt" : "content")]: doc.content,
        },
      };
    });
  }
  const kinds = Object.keys(referenceCatalog) as Kind[];
  return (
    <Modal
      open
      width={media ? 1040 : 640}
      style={{ top: "4vh" }}
      title={label("center") + " · " + count}
      onCancel={close}
      footer={null}
    >
      <div className={styles.picker}>
        <nav>
          {kinds.map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={k === kind}
              onClick={() => {
                if (k === kind) return;
                setKind(k);
                setSearch("");
                setQ("");
                setStack(
                  projectScope && (k === "plan" || k === "project")
                    ? [projectScope]
                    : [],
                );
                setPage(1);
              }}
            >
              {label(k)}
            </button>
          ))}
        </nav>
        {kind === "library" && !folder && (
          <nav>
            {(["recent", "mine", "shared", "favorites", "spaces"] as const).map(
              (v) => (
                <button
                  type="button"
                  key={v}
                  aria-pressed={v === view}
                  onClick={() => {
                    setView(v);
                    setPage(1);
                  }}
                >
                  {t(
                    "library." +
                      {
                        recent: "recent",
                        mine: "myFiles",
                        shared: "sharedWithMe",
                        favorites: "favorites",
                        spaces: "teamSpaces",
                      }[v],
                  )}
                </button>
              ),
            )}
          </nav>
        )}
        {kind === "library" && (
          <Input
            allowClear
            value={search}
            aria-label={t("library.search")}
            placeholder={t("library.search")}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
        {folder &&
          (projectScope && stack.length === 1 && kind !== "library" ? (
            <strong>{folder.name}</strong>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setQ("");
                setStack(stack.slice(0, -1));
                setPage(1);
              }}
            >
              <ChevronLeft size={16} />
              {label("back")} · {folder.name}
            </button>
          ))}
        {loading || busy ? (
          <div role="status">{label("loading")}</div>
        ) : error ? (
          <div role="alert">{label(error)}</div>
        ) : added ? (
          <div role="status">
            <Check size={14} /> {label("added")} · {added}
          </div>
        ) : null}
        {media ? (
          mediaReady && (
            <iframe
              ref={frame}
              title={label(kind)}
              src={"/extensions/media-buddy/?picker=1#/" + media}
            />
          )
        ) : (
          <>
            <div className={styles.rows}>
              {!loading && !error && !rows.length && label("empty")}
              {rows.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  disabled={busy}
                  onClick={() => choose(r)}
                >
                  {r.folder ? <Folder size={16} /> : <FileText size={16} />}
                  {r.name}
                  {!r.folder && <Plus size={16} />}
                </button>
              ))}
            </div>
            {(more || page > 1) && (
              <nav>
                <button
                  type="button"
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                >
                  {label("prev")}
                </button>
                {page}
                <button
                  type="button"
                  disabled={!more}
                  onClick={() => setPage(page + 1)}
                >
                  {label("next")}
                </button>
              </nav>
            )}
          </>
        )}
        <footer>
          <small>{label("notice")}</small>
          <button type="button" onClick={close}>
            {label("done")}
          </button>
        </footer>
      </div>
    </Modal>
  );
}
