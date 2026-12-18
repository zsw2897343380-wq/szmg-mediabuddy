import { useState } from "react";
import { Alert, Button, Checkbox, Input, Modal, Select, Space } from "antd";
import { useTranslation } from "react-i18next";
import {
  filingApi,
  type Filing,
  type LibraryItem,
} from "../api/modules/library";
import { apiErrorMessage } from "../utils/apiError";

type Row = {
  id: string;
  name: string;
  data?: Filing;
  error?: string;
  done?: boolean;
};
function needsConsent(d: Filing) {
  return (
    d.parent !== d.target &&
    (d.shared || d.folders.some((f) => f.id === d.target && f.shared))
  );
}
export default function OrganizeFiles({
  items,
  refresh,
}: {
  items: LibraryItem[];
  refresh: () => void;
}) {
  const { t } = useTranslation(),
    [rows, setRows] = useState<Row[]>([]),
    [busy, setBusy] = useState(false);
  function update(id: string, patch: Partial<Row>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  async function processRows(batch: Row[], apply = false) {
    setBusy(true);
    if (!apply) setRows(batch);
    for (const row of batch) {
      if (row.done) continue;
      try {
        if (apply && row.data) {
          await filingApi.apply(row.id, row.data);
          update(row.id, { done: true, error: undefined });
        } else
          update(row.id, {
            data: await filingApi.preview(row.id),
            error: undefined,
          });
      } catch (e) {
        update(row.id, {
          error: apiErrorMessage(e, t("library.actionFailed"), t),
        });
      }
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
      <Button
        size="small"
        disabled={!items.every((i) => i.can_manage)}
        onClick={() =>
          void processRows(items.map(({ id, name }) => ({ id, name })))
        }
      >
        {t("revision.organize")}
      </Button>
      <Modal
        width={660}
        title={t("revision.organize")}
        open={rows.length > 0}
        onCancel={close}
        closable={!busy}
        maskClosable={false}
        footer={rows.every((r) => r.done) ? null : undefined}
        confirmLoading={busy}
        okButtonProps={{
          disabled: rows.some(
            ({ data: d, done }) =>
              !done && d && needsConsent(d) && !d.acknowledge,
          ),
        }}
        okText={t(
          rows.some((r) => r.error) ? "revision.retry" : "revision.fileNow",
        )}
        onOk={() => void processRows(rows, true)}
      >
        {rows.map(({ id, name, data: d, done, error }) => {
          function patch(fields: Partial<Filing>) {
            if (d) update(id, { data: { ...d, ...fields } });
          }
          const dest = d?.folders.find((f) => f.id === d.target);
          return (
            <section
              key={id}
              style={{ borderTop: "1px solid #8883", paddingBlock: 14 }}
            >
              <strong>{name}</strong>
              {error && <Alert type="error" message={error} />}
              {done ? (
                <Alert type="success" message={t("revision.filed")} />
              ) : (
                d && (
                  <Space direction="vertical" style={{ width: "100%" }}>
                    <small>
                      {t("revision.suggestion")}{" "}
                      {d.matched &&
                        t("revision.matchReason", { name: d.matched })}
                    </small>
                    <label>
                      {t("revision.summary")}
                      <Input.TextArea
                        disabled={busy}
                        maxLength={1200}
                        rows={3}
                        value={d.summary}
                        onChange={(e) => patch({ summary: e.target.value })}
                      />
                    </label>
                    {(["tags", "topic"] as const).map((k) => (
                      <Input
                        key={k}
                        disabled={busy}
                        maxLength={k === "topic" ? 128 : 512}
                        addonBefore={t("revision." + k)}
                        value={d[k]}
                        onChange={(e) => patch({ [k]: e.target.value })}
                      />
                    ))}
                    <Select
                      style={{ width: "100%" }}
                      disabled={busy}
                      value={d.target || ""}
                      onChange={(id) =>
                        patch({ target: id || null, acknowledge: false })
                      }
                      options={[
                        { value: "", label: t("revision.personalRoot") },
                        ...d.folders.map((f) => ({
                          value: f.id,
                          label:
                            f.name +
                            (f.shared
                              ? " · " + t("revision.sharedFolder")
                              : ""),
                        })),
                      ]}
                    />
                    {dest?.conflict && (
                      <Alert
                        type="warning"
                        message={t("revision.conflictName")}
                      />
                    )}
                    {d.duplicates.length > 0 && (
                      <Alert
                        type="warning"
                        message={
                          t("revision.duplicate") +
                          " · " +
                          d.duplicates.join(" / ")
                        }
                      />
                    )}
                    {needsConsent(d) && (
                      <Checkbox
                        disabled={busy}
                        checked={d.acknowledge}
                        onChange={(e) =>
                          patch({ acknowledge: e.target.checked })
                        }
                      >
                        {t("revision.visibility")}
                      </Checkbox>
                    )}
                  </Space>
                )
              )}
            </section>
          );
        })}
      </Modal>
    </>
  );
}
