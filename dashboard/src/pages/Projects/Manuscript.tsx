import { useEffect, useRef, useState } from "react";
import { fromRange } from "dom-anchor-text-position";
import { Button, Alert } from "antd";
import { Underline, Highlighter, MessageSquare, Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Anchor, CommentRow } from "../../api/modules/discussions";
import styles from "./Discussion.module.less";

const colors = {
  yellow: "#eab308",
  red: "#f87171",
  green: "#34b77b",
  blue: "#509af8",
};
export function matches(text: string, a: Anchor) {
  return text.slice(a.start, a.end) === a.exact;
}

export default function Manuscript({
  text,
  comments,
  writable,
  choose,
  active,
  locate,
}: {
  active?: string;
  locate: (id: string) => void;
  text: string;
  comments: CommentRow[];
  writable: boolean;
  choose: (a: Anchor) => void;
}) {
  const { t } = useTranslation();
  const paper = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<{
    start: number;
    end: number;
    x: number;
    y: number;
  }>();
  const palette = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selection) return;
    function dismiss(e: Event) {
      if (!palette.current?.contains(e.target as Node)) setSelection(undefined);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [selection]);
  const [color, setColor] = useState<Anchor["color"]>("yellow");
  const [style, setStyle] = useState<Anchor["style"]>("highlight");
  function select() {
    const current = window.getSelection();
    const root = paper.current;
    setSelection(undefined);
    if (!writable || !root || !current?.rangeCount || current.isCollapsed)
      return;
    const range = current.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return;
    const pos = fromRange(root, range);
    if (!text.slice(pos.start, pos.end).trim()) return;
    const rect = range.getBoundingClientRect?.();
    setSelection({
      ...pos,
      x: Math.max(8, Math.min(window.innerWidth - 310, rect?.left ?? 8)),
      y: Math.max(8, (rect?.top ?? 56) - 52),
    });
  }
  const marks = comments.filter((c) => c.anchor && matches(text, c.anchor));
  const edges = Array.from(
    new Set([
      0,
      text.length,
      ...marks.flatMap((c) => [c.anchor!.start, c.anchor!.end]),
    ]),
  ).sort((a, b) => a - b);
  return (
    <div
      className={styles.paper}
      onScroll={() => setSelection(undefined)}
      onKeyDown={(e) => {
        if (e.key === "Escape") setSelection(undefined);
      }}
    >
      {writable && <small>{t("discussion.hint")}</small>}
      <div
        ref={paper}
        className={styles.manuscript}
        onMouseUp={select}
        onKeyUp={select}
        onTouchEnd={select}
      >
        {edges.slice(1).map((end, i) => {
          const start = edges[i],
            chunk = text.slice(start, end);
          const stack = marks.filter(
            (c) => c.anchor!.start <= start && c.anchor!.end >= end,
          );
          const index = stack.findIndex((c) => c.comment_id === active);
          const mark = stack[Math.max(0, index)];
          if (!mark) return chunk;
          const a = mark.anchor!;
          const ids = stack.map((c) => c.comment_id);
          const cycle = () => locate(ids[(index + 1) % ids.length]);
          return (
            <mark
              key={start}
              data-ids={ids.join(" ")}
              data-active={index >= 0}
              role="button"
              tabIndex={0}
              title={
                stack.length > 1
                  ? t("discussion.cycle", { n: stack.length })
                  : t("discussion.locate")
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  cycle();
                }
              }}
              onClick={() => {
                if (window.getSelection()?.isCollapsed !== false) cycle();
              }}
              style={{
                color: "inherit",
                backgroundColor:
                  a.style === "highlight"
                    ? colors[a.color] + "60"
                    : "transparent",
                borderBottom:
                  a.style === "underline"
                    ? "2px solid " + colors[a.color]
                    : undefined,
              }}
            >
              {chunk}
            </mark>
          );
        })}
      </div>
      {selection && (
        <div
          ref={palette}
          className={styles.palette}
          style={{ left: selection.x, top: selection.y }}
          role="toolbar"
          aria-label={t("discussion.annotate")}
          onMouseDown={(e) => e.preventDefault()}
        >
          {selection.end - selection.start > 4000 ? (
            <Alert message={t("discussion.limit")} type="warning" />
          ) : (
            <>
              {(Object.keys(colors) as Anchor["color"][]).map((key) => (
                <button
                  type="button"
                  key={key}
                  style={{ background: colors[key] }}
                  aria-label={t("discussion." + key)}
                  aria-pressed={color === key}
                  onClick={() => setColor(key)}
                >
                  {color === key && <Check size={14} />}
                </button>
              ))}
              {(["highlight", "underline"] as const).map((key) => (
                <Button
                  size="small"
                  key={key}
                  type={style === key ? "primary" : "text"}
                  aria-pressed={style === key}
                  aria-label={t("discussion." + key)}
                  title={t("discussion." + key)}
                  icon={
                    key === "highlight" ? (
                      <Highlighter size={15} />
                    ) : (
                      <Underline size={15} />
                    )
                  }
                  onClick={() => setStyle(key)}
                />
              ))}
              <Button
                size="small"
                icon={<MessageSquare size={14} />}
                onClick={() => {
                  const { start, end } = selection;
                  choose({
                    start,
                    end,
                    color,
                    style,
                    exact: text.slice(start, end),
                  });
                  setSelection(undefined);
                  window.getSelection()?.removeAllRanges();
                }}
              >
                {t("discussion.comment")}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
