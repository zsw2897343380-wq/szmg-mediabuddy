import { useState, useRef } from "react";
import { Alert, Button, Modal, Space } from "antd";
import { useTranslation } from "react-i18next";
import { importTreeFile, type ImportResult } from "../api/modules/library";
import { apiErrorMessage } from "../utils/apiError";

type Entry = {
  file: File;
  preview?: ImportResult;
  done?: boolean;
  error?: string;
};
export default function ImportTree({
  parent,
  refresh,
}: {
  parent: string | null;
  refresh: () => void;
}) {
  const { t } = useTranslation(),
    input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Entry[]>([]),
    [busy, setBusy] = useState(false);
  async function run(batch: Entry[], commit = false) {
    setBusy(true);
    const result = batch.slice();
    setRows(result.slice());
    const seen = new Map<string, string>();
    for (const [index, row] of batch.entries()) {
      if (row.done) continue;
      const { file } = row;
      try {
        const apply = commit && !!row.preview;
        const preview = await importTreeFile(file, parent, apply);
        const other = seen.get(preview.digest);
        if (other) preview.duplicates.push(other);
        seen.set(preview.digest, file.webkitRelativePath);
        result[index] = { file, preview, done: apply };
      } catch (e) {
        result[index] = {
          ...row,
          error: apiErrorMessage(e, t("library.actionFailed"), t),
        };
      }
      setRows(result.slice());
    }
    setBusy(false);
  }
  function close() {
    if (busy) return;
    if (rows.some((r) => r.done)) refresh();
    setRows([]);
  }
  return (
    <>
      <input
        type="file"
        hidden
        multiple
        {...{ webkitdirectory: "" }}
        ref={input}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) void run(files.map((file) => ({ file })));
        }}
      />
      <Button onClick={() => input.current?.click()}>
        {t("revision.tree")}
      </Button>
      <Modal
        title={t("revision.tree")}
        open={rows.length > 0}
        maskClosable={false}
        onCancel={close}
        closable={!busy}
        confirmLoading={busy}
        footer={rows.every((r) => r.done) ? null : undefined}
        okText={t(
          rows.some((r) => r.error) ? "revision.retry" : "revision.treeSave",
        )}
        onOk={() => void run(rows, true)}
      >
        <Space direction="vertical" style={{ width: "100%" }}>
          <Alert type="info" message={t("revision.treeNote")} />
          {rows.map(({ file, preview: p, error, done }) => (
            <div
              key={file.webkitRelativePath}
              style={{ overflowWrap: "anywhere" }}
            >
              <strong>{file.webkitRelativePath}</strong> ·{" "}
              {done
                ? t("revision.filed")
                : error ||
                  (!p
                    ? "…"
                    : p.conflict
                    ? t("revision.conflictName")
                    : t("revision.ready"))}
              {!done && !!p?.duplicates.length && (
                <Alert
                  type="warning"
                  message={
                    t("revision.duplicate") + " · " + p.duplicates.join(" / ")
                  }
                />
              )}
            </div>
          ))}
        </Space>
      </Modal>
    </>
  );
}
