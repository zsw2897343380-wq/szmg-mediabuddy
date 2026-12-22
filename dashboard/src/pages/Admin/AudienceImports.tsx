import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Collapse,
  Popconfirm,
  Progress,
  Select,
  Space,
  Tag,
  Typography,
} from "antd";
import { useTranslation } from "react-i18next";
import {
  listsApi,
  type Audience,
  type AudienceJob,
  type ImportMode,
} from "../../api/modules/capsuleLists";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { saveBlobAsFile } from "../../utils/saveBlobAsFile";
import { apiErrorMessage } from "../../utils/apiError";

export default function AudienceImports({
  list,
  refresh,
}: {
  list: Audience;
  refresh: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const zone = useServerTimezone();
  const id = list.whitelist_id;
  const input = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<ImportMode>("add");
  const [history, setHistory] = useState<AudienceJob[]>([]);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number>();
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string[]>([]);
  const reload = () => setVersion((n) => n + 1);
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const rows = await listsApi.history(id, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setHistory(rows);
        if (
          rows.some((j) => j.status === "done" && j.revision >= list.revision)
        )
          void latest.current();
        if (rows.some((j) => ["reading", "applying"].includes(j.status)))
          timer = setTimeout(() => void poll(), 1200);
      } catch (e) {
        if (!ctrl.signal.aborted)
          setError(apiErrorMessage(e, t("chatStarters.loadFailed"), t));
      }
    }
    void poll();
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [id, list.revision, version, t]);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      reload();
    } catch (e) {
      setError(apiErrorMessage(e, t("projects.operationFailed"), t));
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  }
  const running = history.some(
    (j) => j.status === "reading" || j.status === "applying",
  );
  return (
    <div style={{ marginBottom: 16 }}>
      <Space wrap>
        <Select<ImportMode>
          aria-label={t("audience.operation")}
          value={mode}
          onChange={setMode}
          options={["add", "replace", "remove"].map((value) => ({
            value,
            label: t("audience." + value + "Mode"),
          }))}
        />
        <input
          hidden
          ref={input}
          type="file"
          accept=".xlsx"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (!/\.xlsx$/i.test(file.name) || file.size > 16 * 1024 * 1024) {
              setError(t("audience.format"));
              return;
            }
            setOpen(["jobs"]);
            setProgress(0);
            void run(() => listsApi.upload(id, file, mode, setProgress));
          }}
        />
        <Button
          loading={progress !== undefined}
          disabled={busy || running}
          onClick={() => input.current?.click()}
        >
          {t("audience.upload")}
        </Button>
        <Button
          type="link"
          disabled={busy}
          onClick={() =>
            void run(async () =>
              saveBlobAsFile(await listsApi.template(), "template.xlsx"),
            )
          }
        >
          {t("audience.template")}
        </Button>
      </Space>
      <Typography.Paragraph type="secondary">
        {t("audience.format")} {t("audience." + mode + "Hint")}
      </Typography.Paragraph>
      {error && (
        <Alert
          type="error"
          message={error}
          action={
            <Button
              onClick={() => {
                setError("");
                reload();
              }}
            >
              {t("common.retry")}
            </Button>
          }
        />
      )}
      {progress !== undefined && <Progress percent={Math.round(progress)} />}
      <Collapse
        size="small"
        activeKey={open}
        onChange={(keys) => setOpen(typeof keys === "string" ? [keys] : keys)}
        items={[
          {
            key: "jobs",
            label: t("audience.history"),
            children:
              history.length === 0
                ? t("audience.noJobs")
                : history.map((j) => {
                    const stats = j.summary;
                    const stale =
                      j.status === "preview" && j.revision !== list.revision;
                    return (
                      <div
                        key={j.import_id}
                        style={{
                          paddingBlock: 10,
                          borderBottom: "1px solid var(--fn-border-color)",
                        }}
                      >
                        <Space wrap>
                          <strong>
                            {t("audience." + j.operation + "Mode")}
                          </strong>
                          <Tag>
                            {t("audience." + (stale ? "stale" : j.status))}
                          </Tag>
                          {formatServerDateTime(j.created_at, zone)}
                        </Space>
                        {j.status === "reading" && (
                          <Progress percent={j.progress} />
                        )}
                        {j.status === "applying" && (
                          <Progress
                            percent={99}
                            status="active"
                            showInfo={false}
                          />
                        )}
                        <div>
                          <Space wrap>
                            {[
                              "total",
                              "valid",
                              "duplicate",
                              "invalid",
                              "existing",
                              "added",
                              "removed",
                            ].map(
                              (k) =>
                                stats[k] !== undefined && (
                                  <span key={k}>
                                    {t("audience.stat_" + k)} {stats[k]}
                                  </span>
                                ),
                            )}
                          </Space>
                        </div>
                        <Space wrap>
                          {j.status === "preview" && (
                            <>
                              <Popconfirm
                                title={t("audience.applyConfirm", {
                                  name: list.name,
                                  add: stats.added,
                                  remove: stats.removed,
                                })}
                                description={t(
                                  "audience." + j.operation + "Hint",
                                )}
                                onConfirm={() =>
                                  run(() => listsApi.confirm(id, j.import_id))
                                }
                              >
                                <Button
                                  type="primary"
                                  danger={j.operation !== "add"}
                                  disabled={stale || busy || running}
                                >
                                  {t("audience.confirm")}
                                </Button>
                              </Popconfirm>
                              <Button
                                disabled={busy}
                                onClick={() =>
                                  void run(() =>
                                    listsApi.discard(id, j.import_id),
                                  )
                                }
                              >
                                {t("common.cancel")}
                              </Button>
                            </>
                          )}
                          {(stats.invalid > 0 || stats.duplicate > 0) && (
                            <Button
                              type="link"
                              onClick={() =>
                                void run(async () =>
                                  saveBlobAsFile(
                                    await listsApi.report(id, j.import_id),
                                    "issues.xlsx",
                                  ),
                                )
                              }
                            >
                              {t("audience.issues")}
                            </Button>
                          )}
                        </Space>
                      </div>
                    );
                  }),
          },
        ]}
      />
    </div>
  );
}
