import { useEffect, useState, useCallback, type ReactNode } from "react";
import { Alert, Button } from "antd";
import { MessagesSquare, Reply, ChevronDown, ChevronUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { commentPreviews, type Preview } from "../../api/modules/discussions";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { Index, useComments } from "./useComments";
import Discussion from "./Discussion";
import styles from "./Discussion.module.less";

export function CommentIndex({
  project,
  tab,
  readOnly,
  children,
}: {
  project: string;
  tab: string;
  readOnly: boolean;
  children: ReactNode;
}) {
  const [rows, setRows] = useState<Preview[]>([]),
    [failed, setFailed] = useState(false),
    [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    const ctrl = new AbortController();
    setFailed(false);
    void commentPreviews(project, ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) setRows(data);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setRows([]);
          setFailed(true);
        }
      });
    return () => ctrl.abort();
  }, [project, revision, tab]);
  return (
    <Index.Provider value={{ project, rows, readOnly, refresh, failed }}>
      {children}
    </Index.Provider>
  );
}

export function RecentComments({ start }: { start: () => void }) {
  const { t } = useTranslation(),
    { rows, failed, refresh, readOnly } = useComments();
  const [more, setMore] = useState(false);
  return (
    <section className={styles.recent}>
      <div className={styles.tools}>
        <h2>
          <MessagesSquare size={17} />
          {t("discussion.recent")}
        </h2>
        <Button size="small" type="primary" onClick={start}>
          {t(readOnly ? "discussion.tab" : "discussion.start")}
        </Button>
      </div>
      {failed ? (
        <Alert
          type="warning"
          message={t("library.loadFailed")}
          action={<Button onClick={refresh}>{t("common.retry")}</Button>}
        />
      ) : !rows.length ? (
        <p>{t("discussion.recentEmpty")}</p>
      ) : (
        <>
          {rows.slice(0, more ? undefined : 3).map((c) => (
            <PreviewLine key={c.comment_id} row={c} />
          ))}
          {rows.length > 3 && (
            <Button type="link" size="small" onClick={() => setMore(!more)}>
              {t(more ? "discussion.less" : "discussion.more", {
                n: rows.length,
              })}
            </Button>
          )}
        </>
      )}
    </section>
  );
}

export function PreviewLine({
  row: c,
  compact,
}: {
  row: Preview;
  compact?: boolean;
}) {
  const { project, readOnly } = useComments(),
    { t } = useTranslation(),
    zone = useServerTimezone();
  const [mode, setMode] = useState<"view" | "reply">();
  const kind = c.plan_id ? "plan" : c.version_id ? "version" : "project";
  const title =
    c.plan_title ??
    (c.filename
      ? c.filename +
        " · V" +
        c.revision +
        (c.paragraph
          ? " · " + t("discussion.paragraph", { n: c.paragraph })
          : "")
      : t("discussion.tab"));
  return (
    <div className={styles.preview}>
      <div className={styles.line}>
        <button
          type="button"
          aria-expanded={!!mode}
          className={styles.summary}
          onClick={() => setMode(mode ? undefined : "view")}
        >
          {!compact && <span className={styles.source}>{title}</span>}
          <span className={compact ? styles.shortSnippet : styles.snippet}>
            <b>{c.author}</b>　{c.preview || c.attachment}
          </span>
          <small>
            {formatServerDateTime(c.created_at, zone)} ·{" "}
            {t("discussion.messages", { n: c.total })}
          </small>
          {mode ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
        {c.resolved_by ? (
          <small>{t("discussion.done", { name: c.resolved_by })}</small>
        ) : (
          !readOnly &&
          !mode && (
            <Button
              type="link"
              size="small"
              icon={<Reply size={14} />}
              onClick={() => setMode("reply")}
            >
              {t("discussion.reply")}
            </Button>
          )
        )}
      </div>
      {mode && (
        <Discussion
          key={mode}
          project={project}
          kind={kind}
          target={c.version_id ?? c.plan_id ?? project}
          thread={c.comment_id}
          replying={mode === "reply"}
        />
      )}
    </div>
  );
}
export function CommentCount({
  plan,
  asset,
  version,
}: {
  plan?: string;
  asset?: string;
  version?: string;
}) {
  const { rows } = useComments();
  const count = rows
    .filter((c) =>
      plan
        ? c.plan_id === plan
        : version
        ? c.version_id === version
        : c.asset_id === asset,
    )
    .reduce((n, c) => n + c.total, 0);
  return count ? <span className={styles.count}>{count}</span> : null;
}
