import { useState, useEffect, useMemo } from "react";
import { Modal, Alert, Button, Select, Space, Input, Popconfirm } from "antd";
import { useTranslation } from "react-i18next";
import { revisions, type History } from "../api/modules/versions";
import { saveBlobAsFile } from "../utils/saveBlobAsFile";
import { apiErrorMessage } from "../utils/apiError";
import { useServerTimezone } from "../hooks/useServerTimezone";
import { formatServerDateTime } from "../utils/formatMessageTime";
export default function RevisionDialog({
  id,
  project,
  close,
  changed,
  revisionActions,
}: {
  id: string;
  project?: string;
  close: () => void;
  changed: () => void;
  revisionActions?: (version: string, name: string) => React.ReactNode;
}) {
  const { t } = useTranslation(),
    zone = useServerTimezone();
  const api = useMemo(() => revisions(id, project), [id, project]);
  const [history, setHistory] = useState<History>(),
    [version, select] = useState(""),
    [original, setOriginal] = useState(""),
    [text, setText] = useState(""),
    [note, setNote] = useState(""),
    [diff, setDiff] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [preview, setPreview] = useState(false);
  const head = history?.versions[0]?.version_id,
    dirty = original !== text,
    editable = history?.editable && version === head;
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(apiErrorMessage(e, t("library.actionFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  async function load(v?: string) {
    const h = await api.history();
    const target = v || h.versions[0].version_id;
    const content = h.text
      ? new TextDecoder("utf-8", { fatal: true }).decode(
          await (await api.file(target)).arrayBuffer(),
        )
      : "";
    setHistory(h);
    select(target);
    setOriginal(content);
    setText(content);
    setDiff("");
    setNote("");
    setPreview(false);
  }
  useEffect(() => {
    void run(() => load());
  }, [api]);
  function commit(fn: () => Promise<unknown>) {
    void run(async () => {
      await fn();
      changed();
      await load();
    });
  }
  return (
    <Modal
      open
      width={850}
      title={history?.name || t("revision.history")}
      footer={null}
      onCancel={() => {
        if (!busy && (!dirty || window.confirm(t("revision.discard")))) close();
      }}
    >
      <Space direction="vertical" style={{ width: "100%" }}>
        {error && (
          <Alert
            type="error"
            message={error}
            action={
              <Button
                onClick={() => {
                  if (!dirty || window.confirm(t("revision.discard")))
                    void run(() => load());
                }}
              >
                {t("revision.reloadHead")}
              </Button>
            }
          />
        )}
        {history && head && (
          <>
            <Space wrap>
              <Select
                aria-label={t("revision.history")}
                style={{ width: 310 }}
                disabled={busy || dirty}
                value={version}
                options={history.versions.map((v) => ({
                  value: v.version_id,
                  label:
                    "V" +
                    v.revision +
                    " · " +
                    formatServerDateTime(v.created_at, zone) +
                    " · " +
                    (v.author || "—"),
                }))}
                onChange={(v) => void run(() => load(v))}
              />
              <Button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await saveBlobAsFile(await api.file(version), history.name);
                  })
                }
              >
                {t("library.download")}
              </Button>
              {version && !busy && revisionActions?.(version, history.name)}
              {version !== head && history.text && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    void run(async () =>
                      setDiff(
                        (await api.compare(version, head)).diff ||
                          t("revision.same"),
                      ),
                    )
                  }
                >
                  {t("revision.compare")}
                </Button>
              )}
              {version !== head && history.editable && (
                <Popconfirm
                  title={t("revision.warn")}
                  onConfirm={() =>
                    commit(() => api.save({ base: head, restore: version }))
                  }
                >
                  <Button disabled={busy}>{t("revision.restore")}</Button>
                </Popconfirm>
              )}
            </Space>
            {history.versions.find((v) => v.version_id === version)?.note}
            {history.text &&
              (editable && !preview ? (
                <Input.TextArea
                  aria-label={t("revision.edit")}
                  disabled={busy}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  autoSize={{ minRows: 10, maxRows: 19 }}
                />
              ) : (
                <pre
                  style={{
                    whiteSpace: "pre-wrap",
                    maxHeight: "40vh",
                    overflow: "auto",
                  }}
                >
                  {text}
                </pre>
              ))}
            {diff && (
              <pre style={{ maxHeight: "35vh", overflow: "auto" }}>{diff}</pre>
            )}
            {editable && (
              <Space wrap>
                {history.text && (
                  <Button onClick={() => setPreview(!preview)}>
                    {t(preview ? "revision.edit" : "revision.preview")}
                  </Button>
                )}
                {dirty ? (
                  <>
                    <Input
                      maxLength={500}
                      value={note}
                      placeholder={t("revision.note")}
                      onChange={(e) => setNote(e.target.value)}
                    />
                    <Button
                      onClick={() => void navigator.clipboard.writeText(text)}
                    >
                      {t("revision.copy")}
                    </Button>
                    <Button
                      type="primary"
                      loading={busy}
                      onClick={() =>
                        commit(() => api.save({ base: head, text, note }))
                      }
                    >
                      {t("revision.save")}
                    </Button>
                  </>
                ) : (
                  <label>
                    {t("revision.upload")}{" "}
                    <input
                      type="file"
                      disabled={busy}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) commit(() => api.upload(head, file));
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
              </Space>
            )}
          </>
        )}
      </Space>
    </Modal>
  );
}
