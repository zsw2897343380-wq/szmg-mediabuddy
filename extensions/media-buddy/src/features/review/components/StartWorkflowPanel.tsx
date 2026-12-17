import { Send } from "lucide-react";
import type { FormEvent } from "react";
import { Panel, SectionTitle } from "@/components/ui";
import type { StartWorkflowForm } from "../model/types";

interface StartWorkflowPanelProps {
  form: StartWorkflowForm;
  busy: boolean;
  onChange: (patch: Partial<StartWorkflowForm>) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCollapse: () => void;
}

export function StartWorkflowPanel({
  form,
  busy,
  onChange,
  onSubmit,
  onCollapse,
}: StartWorkflowPanelProps) {
  return (
    <Panel>
      <SectionTitle title="发起视频审核" />
      <form className="filter-bar wrap workflow-form" onSubmit={onSubmit}>
        <input
          className="compact-input wide"
          value={form.fileId}
          onChange={(event) => onChange({ fileId: event.target.value })}
          placeholder="视频文件 ID"
          aria-label="视频文件 ID"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="next"
        />
        <input
          className="compact-input wide"
          value={form.fileName}
          onChange={(event) => onChange({ fileName: event.target.value })}
          placeholder="文件名"
          aria-label="文件名"
          enterKeyHint="send"
        />
        <button type="submit" className="btn btn-primary" disabled={busy}>
          <Send size={14} /> 提交
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCollapse}>
          收起
        </button>
      </form>
    </Panel>
  );
}
