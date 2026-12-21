import { useEffect, useState } from "react";
import { Alert, Button, Pagination, Select, Spin } from "antd";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import EventDetail from "./EventDetail";
import {
  projectEvents,
  eventPageSize,
  type ProjectEvent,
  categories,
  type EventView,
  type ProjectFeed,
} from "../../api/modules/projectEvents";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { apiErrorMessage } from "../../utils/apiError";
import { useComments } from "./useComments";
import styles from "./ProjectEvents.module.less";

export default function ProjectEvents({
  project,
  active,
  setUnread,
  openAssets,
  openConfig,
  openMembers,
}: {
  project: string;
  active: boolean;
  setUnread: (n: number) => void;
  openAssets: () => void;
  openConfig: () => void;
  openMembers: () => void;
}) {
  const { t } = useTranslation(),
    zone = useServerTimezone();
  const { rows } = useComments();
  const [selected, select] = useState<ProjectEvent>();
  const [feed, setFeed] = useState<ProjectFeed>();
  const [view, setView] = useState<EventView>("all");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [revision, reload] = useState(0);
  const [error, setError] = useState<unknown>();
  const refresh = () => reload((n) => n + 1);
  useEffect(() => {
    const poll = () => {
      if (!document.hidden) refresh();
    };
    const timer = window.setInterval(poll, 30000);
    window.addEventListener("focus", poll);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", poll);
    };
  }, []);
  async function read(id?: string) {
    try {
      await projectEvents.read(project, id);
      refresh();
    } catch (e) {
      setError(e);
    }
  }
  function open(row: ProjectEvent) {
    if (row.unread) void read(row.event_id);
    switch (row.category) {
      case "config":
        return openConfig();
      case "member":
        return openMembers();
      case "file":
        if (!row.filename || row.asset_kind === "folder") return openAssets();
        break;
    }
    select(row);
  }

  useEffect(() => {
    const ctrl = new AbortController();
    setError(undefined);
    void projectEvents
      .list(project, view, category, page, ctrl.signal)
      .then((data) => {
        if (ctrl.signal.aborted) return;
        if (page > 1 && !data.items.length) setPage(1);
        setFeed(data);
        setUnread(data.unread);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) {
          setFeed(undefined);
          setUnread(0);
          setError(e);
        }
      });
    return () => ctrl.abort();
  }, [project, view, category, page, revision, active, rows, setUnread]);
  const label = (key: string) => t("projectEvents." + key);
  return (
    <section className={styles.panel} aria-label={label("title")}>
      <div className={styles.tools}>
        <h2>{label("title")}</h2>
        {(
          [
            "all",
            "mine",
            "unread",
            ...(feed?.can_audit ? ["audit"] : []),
          ] as EventView[]
        ).map((key) => (
          <Button
            key={key}
            type={key === view ? "primary" : "text"}
            aria-pressed={key === view}
            size="small"
            onClick={() => {
              if (key !== view) {
                setFeed(undefined);
                setView(key);
                setPage(1);
              }
            }}
          >
            {label(key)}
            {key === "unread" && feed?.unread ? " " + feed.unread : ""}
          </Button>
        ))}
        <Select
          size="small"
          aria-label={label("category")}
          value={category}
          onChange={(value) => {
            setCategory(value);
            setPage(1);
          }}
          options={["", ...categories].map((value) => ({
            value,
            label: label(value || "category"),
          }))}
        />
        {feed?.unread ? (
          <Button type="link" size="small" onClick={() => void read()}>
            {label("readAll")}
          </Button>
        ) : null}
        <Button
          size="small"
          type="text"
          onClick={refresh}
          aria-label={t("common.refresh")}
          icon={<RefreshCw size={14} />}
        />
      </div>
      {view === "audit" && <p>{label("auditHint")}</p>}
      {error != null ? (
        <Alert
          type="error"
          message={apiErrorMessage(error, t("projects.loadFailed"), t)}
        />
      ) : !feed ? (
        <Spin />
      ) : !feed.items.length ? (
        <p>{label("empty")}</p>
      ) : (
        <ul>
          {feed.items.map((row) => (
            <li key={row.event_id} data-unread={row.unread}>
              <span className={styles.type}>{label(row.category)}</span>
              <div className={styles.body}>
                <button
                  type="button"
                  className={styles.jump}
                  onClick={() => open(row)}
                  disabled={
                    (row.category === "plan" && !row.plan_title) ||
                    (row.category === "comment" && !row.comment_id) ||
                    row.action === "removeFile" ||
                    row.action === "unbind"
                  }
                >
                  <b>{row.actor}</b> {label(row.action)}{" "}
                  {row.label || row.filename || row.plan_title}
                </button>
                {row.direct && (
                  <small className={styles.personal}>{label("personal")}</small>
                )}
                {view === "audit" && (
                  <small className={styles.audit}>
                    {label("identity")} <code>{row.event_id}</code>{" "}
                    {row.target && (
                      <>
                        {label("object")}{" "}
                        <code>{row.comment_id ?? row.target}</code>
                      </>
                    )}
                  </small>
                )}
              </div>
              <time>{formatServerDateTime(row.created_at, zone)}</time>
              {row.unread && (
                <Button
                  size="small"
                  type="link"
                  onClick={() => void read(row.event_id)}
                >
                  {label("read")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {feed && feed.total > eventPageSize && (
        <Pagination
          size="small"
          current={page}
          onChange={setPage}
          total={feed.total}
          pageSize={eventPageSize}
          showSizeChanger={false}
        />
      )}
      {selected && (
        <EventDetail
          project={project}
          row={selected}
          close={() => select(undefined)}
          changed={refresh}
        />
      )}
    </section>
  );
}
