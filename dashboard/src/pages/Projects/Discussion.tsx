import Manuscript, { matches } from "./Manuscript";
import { useRef, useState, useEffect, useMemo } from "react";
import { Alert, Button, Input, Select, Space, Spin, Tag, Upload } from "antd";
import { Paperclip, RefreshCw, Reply, CheckCircle2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  discussions,
  type CommentRow,
  type Anchor,
  type DiscussionState,
  type Topic,
} from "../../api/modules/discussions";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import { saveBlobAsFile } from "../../utils/saveBlobAsFile";
import { apiErrorMessage } from "../../utils/apiError";
import { useComments } from "./useComments";
import styles from "./Discussion.module.less";

export default function Discussion({
  project,
  kind = "project",
  target = project,
  thread,
  replying,
  review,
}: {
  project: string;
  kind?: Topic;
  target?: string;
  thread?: string;
  replying?: boolean;
  review?: boolean;
}) {
  const { t } = useTranslation(),
    zone = useServerTimezone();
  const api = useMemo(
    () => discussions(project, kind, target),
    [project, kind, target],
  );
  const [state, setState] = useState<DiscussionState>(),
    [error, setError] = useState<unknown>(),
    [busy, setBusy] = useState(false),
    [tick, setTick] = useState(0);
  const [replyId, setReplyId] = useState(replying ? thread : undefined);
  const index = useComments();
  const reviewRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string>();
  function locate(id: string, toText: boolean) {
    setActive(id);
    const target = reviewRef.current?.querySelector(
      toText
        ? 'mark[data-ids~="' + id + '"]'
        : 'article[data-thread="' + id + '"]',
    );
    target?.scrollIntoView?.({ block: "center" });
  }
  const [anchor, setAnchor] = useState<Anchor>();
  const [posted, setPosted] = useState(0);
  const [filter, setFilter] = useState<"all" | "open" | "closed">("all");
  useEffect(() => {
    const ctrl = new AbortController();
    setError(undefined);

    void api
      .list(ctrl.signal)
      .then((s) => {
        if (!ctrl.signal.aborted) setState(s);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) {
          setError(e);
          setState(undefined);
        }
      });
    return () => ctrl.abort();
  }, [api, tick]);
  const refresh = () => {
    setTick((v) => v + 1);
    index.refresh();
  };
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  function send(
    body: string,
    mentions: number[],
    file?: File,
    parent?: string,
    paragraph?: number,
  ) {
    return run(async () => {
      if (anchor && !parent)
        await api.post(body, mentions, file, undefined, undefined, anchor);
      else await api.post(body, mentions, file, parent, paragraph);
      if (parent) setReplyId(undefined);
      else {
        if (filter === "closed") setFilter("all");
        setAnchor(undefined);
        setPosted((n) => n + 1);
      }
      refresh();
    });
  }
  const roots =
    state?.comments
      .filter(
        (c) =>
          !c.parent_id &&
          (!thread || c.comment_id === thread) &&
          (filter === "all" || (filter === "closed") === !!c.resolved_by),
      )
      .reverse() ?? [];
  const replies = new Map<string, CommentRow[]>();
  for (const c of state?.comments ?? []) {
    if (c.parent_id) {
      const items = replies.get(c.parent_id) ?? [];
      items.push(c);
      replies.set(c.parent_id, items);
    }
  }
  function message(c: CommentRow) {
    return (
      <div
        key={c.comment_id}
        className={c.parent_id ? styles.reply : undefined}
      >
        <Space wrap>
          <span className={styles.avatar}>
            {c.author.slice(0, 1).toUpperCase()}
          </span>
          <strong>{c.author}</strong>
          <small>{formatServerDateTime(c.created_at, zone)}</small>
          {c.resolved_by && (
            <Tag color="green">
              {t("discussion.done", { name: c.resolved_by })}
            </Tag>
          )}
        </Space>
        {c.anchor &&
          (review && state && matches(state.text, c.anchor) ? (
            <button
              className={styles.jump}
              type="button"
              onClick={() => locate(c.comment_id, true)}
              title={t("discussion.locate")}
            >
              <span className={styles.quote}>{c.anchor.exact}</span>
            </button>
          ) : (
            <blockquote className={styles.quote}>
              {review && <small>{t("discussion.detached")} · </small>}
              {c.anchor.exact}
            </blockquote>
          ))}
        {c.paragraph && (
          <blockquote>
            {t("discussion.paragraph", { n: c.paragraph })} · {c.excerpt}
          </blockquote>
        )}
        <div className={styles.content}>
          {c.mentions.map((name) => (
            <Tag color="blue" key={name}>
              @{name}
            </Tag>
          ))}
          {c.body}
        </div>
        {c.filename && (
          <Button
            type="link"
            size="small"
            icon={<Paperclip size={14} />}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await saveBlobAsFile(
                  await api.attachment(c.comment_id),
                  c.filename!,
                );
              })
            }
          >
            {c.filename}
          </Button>
        )}
      </div>
    );
  }
  const feed = (
    <section className={styles.feed}>
      {!thread && (
        <div className={styles.tools}>
          <Space size={2} wrap>
            {(["all", "open", "closed"] as const).map((value) => (
              <Button
                key={value}
                size="small"
                aria-pressed={filter === value}
                type={filter === value ? "primary" : "text"}
                onClick={() => {
                  setFilter(value);
                  setActive(undefined);
                }}
              >
                {t("discussion." + value)}
              </Button>
            ))}
          </Space>
          <Button
            disabled={busy}
            type="text"
            icon={<RefreshCw size={15} />}
            onClick={refresh}
          >
            {t("discussion.refresh")}
          </Button>
        </div>
      )}
      {error != null && (
        <Alert
          type="error"
          message={apiErrorMessage(error, t("library.actionFailed"), t)}
        />
      )}
      {!state && error == null && <Spin />}
      {state?.writable && !thread && (
        <Composer
          key={posted}
          anchor={anchor}
          cancel={() => setAnchor(undefined)}
          state={state}
          kind={kind}
          busy={busy}
          send={send}
        />
      )}
      {state && !roots.length && (
        <p>
          {t(
            filter === "closed"
              ? "discussion.noneClosed"
              : filter === "open"
              ? "discussion.noneOpen"
              : "discussion.empty",
          )}
        </p>
      )}
      {roots.map((c) => (
        <article
          key={c.comment_id}
          data-thread={c.comment_id}
          data-active={active === c.comment_id}
        >
          {message(c)}
          {replies.get(c.comment_id)?.map(message)}
          <Space>
            {state?.writable && !c.resolved_by && replyId !== c.comment_id && (
              <Button
                size="small"
                type="link"
                disabled={busy}
                icon={<Reply size={15} />}
                onClick={() => setReplyId(c.comment_id)}
              >
                {t("discussion.reply")}
              </Button>
            )}
            {c.can_resolve && (
              <Button
                size="small"
                type="text"
                icon={<CheckCircle2 size={14} />}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await api.resolve(c.comment_id, !c.resolved_by);
                    if (replyId === c.comment_id) setReplyId(undefined);
                    refresh();
                  })
                }
              >
                {t(c.resolved_by ? "discussion.reopen" : "discussion.resolve")}
              </Button>
            )}
          </Space>
          {state?.writable && !c.resolved_by && replyId === c.comment_id && (
            <Composer
              state={state}
              kind={kind}
              busy={busy}
              reply={c}
              cancel={() => setReplyId(undefined)}
              send={send}
            />
          )}
        </article>
      ))}
    </section>
  );
  if (!review || !state) return feed;
  return (
    <div ref={reviewRef} className={styles.review}>
      {state.text ? (
        <Manuscript
          text={state.text}
          comments={roots}
          writable={state.writable && !busy}
          choose={setAnchor}
          active={active}
          locate={(id) => locate(id, false)}
        />
      ) : (
        <div className={styles.paper}>
          <Alert type="info" message={t("discussion.noText")} />
        </div>
      )}
      <aside>{feed}</aside>
    </div>
  );
}

function Composer({
  anchor,
  state,
  kind,
  busy,
  send,
  reply,
  cancel,
}: {
  anchor?: Anchor;
  state: DiscussionState;
  kind: Topic;
  busy: boolean;
  send: (
    body: string,
    mentions: number[],
    file?: File,
    parent?: string,
    paragraph?: number,
  ) => Promise<void>;
  reply?: CommentRow;
  cancel?: () => void;
}) {
  const { t } = useTranslation();
  const input = useRef<React.ComponentRef<typeof Input.TextArea>>(null);
  useEffect(() => {
    if (anchor) {
      input.current?.focus();
      input.current?.resizableTextArea?.textArea.scrollIntoView?.({
        block: "nearest",
      });
    }
  }, [anchor]);
  const [body, setBody] = useState(""),
    [file, setFile] = useState<File>(),
    [mentions, setMentions] = useState<number[]>([]),
    [paragraph, setParagraph] = useState<number>();
  return (
    <div className={styles.compose}>
      {reply ? (
        <Tag closable onClose={cancel}>
          {t("discussion.respond", { name: reply.author })} ·{" "}
          {reply.body.slice(0, 40) || reply.filename}
        </Tag>
      ) : anchor ? (
        <div>
          <blockquote className={styles.quote}>{anchor.exact}</blockquote>
          <Button disabled={busy} size="small" onClick={cancel}>
            {t("common.cancel")}
          </Button>
        </div>
      ) : (
        kind === "version" && (
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            style={{ width: "100%" }}
            placeholder={t("discussion.whole")}
            aria-label={t("discussion.whole")}
            value={paragraph}
            onChange={setParagraph}
            disabled={busy || !state.paragraphs.length}
            options={state.paragraphs.map((line, i) => ({
              value: i + 1,
              label: t("discussion.paragraph", { n: i + 1 }) + " · " + line,
            }))}
          />
        )
      )}
      <Input.TextArea
        ref={input}
        autoFocus={!!reply}
        aria-label={t(reply ? "discussion.reply" : "discussion.prompt")}
        placeholder={
          reply
            ? t("discussion.respond", { name: reply.author })
            : t("discussion.prompt")
        }
        autoSize={{ minRows: 2, maxRows: 8 }}
        value={body}
        maxLength={5000}
        disabled={busy}
        onChange={(e) => setBody(e.target.value)}
      />
      <div className={styles.actions}>
        <Select
          mode="multiple"
          maxTagCount="responsive"
          optionFilterProp="label"
          placeholder={t("discussion.mention")}
          aria-label={t("discussion.mention")}
          disabled={busy}
          value={mentions}
          onChange={setMentions}
          options={state.members.map((m) => ({
            value: m.user_id,
            label: m.display_name
              ? m.display_name + " · " + m.username
              : m.username,
          }))}
        />
        <Upload
          disabled={busy}
          maxCount={1}
          showUploadList={false}
          beforeUpload={(f) => {
            setFile(f);
            return false;
          }}
        >
          <Button icon={<Paperclip size={14} />} disabled={busy}>
            {t("discussion.attach")}
          </Button>
        </Upload>
        <Button
          type="primary"
          loading={busy}
          disabled={!body.trim() && !file && !anchor}
          onClick={() =>
            void send(
              body.trim(),
              mentions,
              file,
              reply?.comment_id,
              reply ? undefined : paragraph,
            )
          }
        >
          {t(
            reply
              ? "discussion.reply"
              : anchor && !body.trim() && !file
              ? "discussion.saveMark"
              : "discussion.post",
          )}
        </Button>
      </div>
      {file && (
        <Tag closable onClose={() => setFile(undefined)}>
          {file.name}
        </Tag>
      )}
    </div>
  );
}
