import { DubbingReference } from "./DubbingReference";
import { ChevronRight, FileText, Search } from "lucide-react";
import { useState } from "react";
import { Drawer, ErrorBanner, LoadingBlock, Pagination } from "@/components/ui";
import type { AudioInput, StudioDraft, Voice } from "../model/types";
import { useStudioVoiceOptions } from "../hooks/useStudioQueries";
import { STUDIO_LIBRARY_PAGE_SIZE } from "../model/constants";

export function VoiceEditor({
  busy,
  submit,
}: {
  busy: boolean;
  submit: (input: AudioInput) => void;
}) {
  const [draft, setDraft] = useState<StudioDraft>({ name: "", script: "" });
  const [editing, setEditing] = useState<StudioDraft | null>(null);
  const [excluded, setExcluded] = useState<number[]>([]);
  const [settings, setSettings] = useState(false);
  const [voice, setVoice] = useState<Voice>();
  const [speed, setSpeed] = useState(1);
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const options = useStudioVoiceOptions(undefined, true, term, page, settings);
  const paragraphs = draft.script
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const script = paragraphs
    .filter((_, index) => !excluded.includes(index))
    .join("\n");

  return (
    <>
      <section className="desktop-script voice-form">
        <input
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          maxLength={60}
          placeholder="稿件标题（选填）"
          aria-label="稿件标题"
        />
        <textarea
          value={draft.script}
          onChange={(event) => {
            setDraft({ ...draft, script: event.target.value });
            setExcluded([]);
          }}
          placeholder="输入或粘贴需要配音的文稿，换行分段"
          aria-label="配音稿件"
        />
      </section>
      <button
        type="button"
        className="module-picker"
        onClick={() => setEditing(draft)}
      >
        <FileText size={20} />
        <span>
          <small>待配音稿件</small>
          <strong>
            {draft.name || (draft.script ? "未命名稿件" : "新建配音稿件")}
          </strong>
        </span>
        <em>{draft.script ? "编辑稿件" : "输入文稿"}</em>
        <ChevronRight size={16} />
      </button>
      <DubbingReference
        busy={busy}
        input={{ name: draft.name, script, speed, timbreName: voice?.name }}
      />
      <div className="voice-selection">
        <div className="voice-body-head">
          <h2>配音正文</h2>
          <label>
            <input
              type="checkbox"
              checked={!!paragraphs.length && !excluded.length}
              disabled={!paragraphs.length}
              onChange={(event) =>
                setExcluded(
                  event.target.checked
                    ? []
                    : paragraphs.map((_, index) => index),
                )
              }
            />
            全选正文
          </label>
        </div>
        {!paragraphs.length && (
          <p className="module-description">
            输入或粘贴文稿后，可选择需要配音的段落。
          </p>
        )}
        {paragraphs.map((paragraph, index) => (
          <label className="voice-paragraph" key={index}>
            <input
              type="checkbox"
              checked={!excluded.includes(index)}
              onChange={(event) =>
                setExcluded((current) =>
                  event.target.checked
                    ? current.filter((item) => item !== index)
                    : [...current, index],
                )
              }
            />
            <span>{paragraph}</span>
          </label>
        ))}
      </div>
      <footer className="voice-footer">
        <button
          type="button"
          className="module-picker"
          onClick={() => setSettings(true)}
        >
          <span>
            <strong>{voice?.name || "选择音色"}</strong>
            <small>{speed.toFixed(2)}×</small>
          </span>
          <em>配音设置</em>
          <ChevronRight size={16} />
        </button>
        <button
          type="button"
          className="voice-generate"
          disabled={!voice || !script || busy}
          onClick={() => {
            if (voice && script)
              submit({
                name: draft.name.trim() || "未命名稿件",
                script,
                speed,
                timbreKey: voice.timbreNo,
                timbreName: voice.name,
              });
          }}
        >
          生成配音
        </button>
        <p>
          已选 {paragraphs.length - excluded.length} 段 ·{" "}
          {script.replace(/\s/g, "").length} 字
        </p>
      </footer>
      <Drawer
        open={editing !== null}
        title="新建配音稿件"
        onClose={() => setEditing(null)}
        sheet
      >
        {editing && (
          <form
            className="voice-form"
            onSubmit={(event) => {
              event.preventDefault();
              setDraft(editing);
              setExcluded([]);
              setEditing(null);
            }}
          >
            <input
              value={editing.name}
              onChange={(event) =>
                setEditing({ ...editing, name: event.target.value })
              }
              maxLength={60}
              placeholder="稿件标题（选填）"
              aria-label="稿件标题"
            />
            <textarea
              value={editing.script}
              onChange={(event) =>
                setEditing({ ...editing, script: event.target.value })
              }
              rows={7}
              placeholder="输入或粘贴需要配音的文稿，换行分段"
              aria-label="配音稿件"
            />
            <button
              className="voice-generate"
              disabled={!editing.script.trim()}
            >
              使用稿件
            </button>
          </form>
        )}
      </Drawer>
      <Drawer
        open={settings}
        title="配音设置"
        onClose={() => setSettings(false)}
        sheet
      >
        <div className="voice-form">
          <label htmlFor="voice-speed">
            语速 <output>{speed.toFixed(2)}×</output>
          </label>
          <div className="mode-tabs">
            {[0.75, 1, 1.25].map((value, index) => (
              <button
                type="button"
                className={speed === value ? "active" : ""}
                key={value}
                onClick={() => setSpeed(value)}
              >
                {["慢", "正常", "快"][index]}
              </button>
            ))}
          </div>
          <input
            id="voice-speed"
            type="range"
            min="0.5"
            max="2"
            step="0.05"
            value={speed}
            onChange={(event) => setSpeed(Number(event.target.value))}
          />
          <div className="search-input">
            <Search size={16} />
            <input
              value={term}
              placeholder="搜索音色"
              onChange={(event) => {
                setTerm(event.target.value);
                setPage(1);
              }}
              aria-label="搜索音色"
            />
          </div>
          {options.error && (
            <ErrorBanner
              message={options.error}
              onRetry={() => void options.refresh()}
            />
          )}
          {options.loading && <LoadingBlock label="正在获取音色…" />}
          {options.data?.rows.map((item) => (
            <div className="voice-option" key={item.id}>
              <label>
                <input
                  type="radio"
                  name="voice"
                  checked={voice?.id === item.id}
                  onChange={() => setVoice(item)}
                />{" "}
                {item.name}
              </label>
              {item.audioIdUrl && (
                <audio
                  controls
                  preload="none"
                  src={item.audioIdUrl}
                  aria-label={item.name + "试听"}
                />
              )}
            </div>
          ))}
          {options.data && (
            <Pagination
              page={page}
              pageSize={STUDIO_LIBRARY_PAGE_SIZE}
              total={options.data.total}
              onChange={setPage}
            />
          )}
          <button
            type="button"
            className="voice-generate"
            onClick={() => setSettings(false)}
          >
            完成
          </button>
        </div>
      </Drawer>
    </>
  );
}
