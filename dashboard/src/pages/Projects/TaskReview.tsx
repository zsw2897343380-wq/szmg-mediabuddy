import DraftDiscussion from "./DraftDiscussion";
import RevisionDialog from "../../components/RevisionDialog";
import { useState } from "react";
import {
  Alert,
  Button,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Tag,
  Typography,
} from "antd";
import { useTranslation } from "react-i18next";
import {
  taskWorkApi,
  type ReviewAction,
  type ReviewEvent,
  type TaskState,
} from "../../api/modules/projectWork";
import { revisions, type History } from "../../api/modules/versions";
import { saveBlobAsFile } from "../../utils/saveBlobAsFile";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { formatServerDateTime } from "../../utils/formatMessageTime";

export default function TaskReview({
  project,
  tid,
  state,
  reload,
  busy,
  run,
}: {
  project: string;
  tid: string;
  state: TaskState;
  reload: () => Promise<void>;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
}) {
  const { t } = useTranslation(),
    zone = useServerTimezone();
  const [editing, setEditing] = useState(false);
  const [asset, setAsset] = useState<string>(),
    [version, setVersion] = useState<string>(),
    [history, setHistory] = useState<History>(),
    [reviewer, setReviewer] = useState<number>(),
    [note, setNote] = useState(""),
    [preview, setPreview] = useState<{ title: string; text: string }>();
  const latest = state.reviews[0],
    pending = latest?.action === "submit",
    returned = state.reviews.find((r) => r.action === "return");
  const canSubmit = state.can_edit && !pending && latest?.action !== "final";
  const files = state.files.filter(
    (f) => !returned || f.id === returned.asset_id,
  );
  const people = state.members.filter((m) =>
    state.reviewers.includes(m.user_id),
  );
  const label = latest
    ? {
        submit: "pending",
        return: "returned",
        withdraw: "draftOnly",
        final: "approved",
      }[latest.action]
    : "reviewStart";
  function choose(id: string) {
    setAsset(id);
    setVersion(undefined);
    setHistory(undefined);
    void run(async () => {
      const h = await revisions(id, project).history();
      setHistory(h);
      setVersion(
        h.versions.find((v) => v.revision > (returned?.number ?? 0))
          ?.version_id,
      );
    });
  }
  function read(r: ReviewEvent) {
    void run(async () => {
      const file = await revisions(r.asset_id, project).file(r.version_id);
      if (/\.(md|markdown|txt)$/i.test(r.name))
        setPreview({
          title: r.name + " · V" + r.number,
          text: await file.text(),
        });
      else await saveBlobAsFile(file, r.name);
    });
  }
  function decision(action: ReviewAction) {
    const chosen =
      action === "submit"
        ? { asset_id: asset, version_id: version, reviewer }
        : latest;
    const number =
      action === "submit"
        ? history?.versions.find((v) => v.version_id === version)?.revision
        : latest?.number;
    const name = action === "submit" ? history?.name : latest?.name;
    const disabled =
      busy ||
      !number ||
      !chosen?.reviewer ||
      (action === "return" && !note.trim());
    return (
      <Popconfirm
        disabled={disabled}
        title={t("projectWork.decision", { name, n: number })}
        onConfirm={() =>
          void run(async () => {
            await taskWorkApi.review(project, tid, {
              asset_id: chosen.asset_id!,
              version_id: chosen.version_id!,
              reviewer: chosen.reviewer!,
              action,
              note,
              revision: state.revision,
            });
            setNote("");
            setHistory(undefined);
            setVersion(undefined);
            setAsset(undefined);
            await reload();
          })
        }
      >
        <Button
          type={
            action === "final" || action === "submit" ? "primary" : "default"
          }
          disabled={disabled}
        >
          {t(
            "projectWork." +
              (action === "submit" && returned ? "resubmit" : action),
          )}
        </Button>
      </Popconfirm>
    );
  }
  return (
    <Space direction="vertical" size="middle" style={{ width: "100%" }}>
      <div>
        <Tag
          color={
            pending ? "gold" : latest?.action === "final" ? "green" : "default"
          }
        >
          {t("projectWork." + label)}
        </Tag>
        <Typography.Text type="secondary">
          {t("projectWork.pinned")}
        </Typography.Text>
      </div>
      {canSubmit &&
        (!files.length ? (
          <Alert type="info" message={t("projectWork.noFiles")} />
        ) : !people.length ? (
          <Alert type="info" message={t("projectWork.noReviewer")} />
        ) : (
          <>
            <Select
              showSearch
              optionFilterProp="label"
              style={{ width: "100%" }}
              placeholder={t("projectWork.manuscript")}
              value={asset}
              disabled={busy}
              onChange={choose}
              options={files.map((f) => ({
                value: f.id,
                label: f.name + " · " + f.id.slice(-6),
              }))}
            />
            <Space wrap>
              <Select
                style={{ width: 245 }}
                disabled={busy || !history}
                placeholder={t("projectWork.version")}
                value={version}
                onChange={setVersion}
                options={history?.versions.map((v) => ({
                  value: v.version_id,
                  disabled: v.revision <= (returned?.number ?? 0),
                  label:
                    "V" +
                    v.revision +
                    " · " +
                    formatServerDateTime(v.created_at, zone),
                }))}
              />
              <Select
                style={{ width: 190 }}
                showSearch
                optionFilterProp="label"
                placeholder={t("projectWork.reviewer")}
                value={reviewer}
                onChange={setReviewer}
                options={people.map((m) => ({
                  value: m.user_id,
                  label: m.display_name
                    ? m.display_name + " · " + m.username
                    : m.username,
                }))}
              />
            </Space>
            {history && asset && history.editable && (
              <Button onClick={() => setEditing(true)}>
                {t("revision.history")}
              </Button>
            )}
            {editing && asset && (
              <RevisionDialog
                id={asset}
                project={project}
                close={() => setEditing(false)}
                changed={() => choose(asset)}
              />
            )}
            {history && !version && !history.editable && (
              <Alert type="warning" message={t("projectWork.returnHint")} />
            )}
          </>
        ))}
      {((canSubmit && files.length > 0 && people.length > 0) ||
        state.can_review ||
        state.can_withdraw) && (
        <>
          <Input.TextArea
            maxLength={2000}
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("projectWork.reviewNote")}
          />
          <Space wrap>
            {canSubmit && decision("submit")}
            {state.can_review && (
              <>
                <Typography.Text type="secondary">
                  {t("projectWork.returnAccess")}
                </Typography.Text>
                {decision("return")}
                {decision("final")}
              </>
            )}
            {state.can_withdraw && decision("withdraw")}
          </Space>
        </>
      )}
      {state.reviews.map((r) => (
        <div
          key={r.revision}
          style={{
            borderTop: "1px solid var(--fn-border-color)",
            paddingTop: 12,
            overflowWrap: "anywhere",
          }}
        >
          <strong>
            {r.name} · V{r.number}
          </strong>
          <Button type="link" disabled={busy} onClick={() => read(r)}>
            {t(
              /\.(md|markdown|txt)$/i.test(r.name)
                ? "projectWork.read"
                : "projectWork.download",
            )}
          </Button>
          <DraftDiscussion
            project={project}
            asset={r.asset_id}
            name={r.name}
            version={r.version_id}
          />
          <div>
            {r.actor} · {t("projectWork." + r.action)} ·{" "}
            {t("projectWork.reviewer")}{" "}
            {state.members.find((m) => m.user_id === r.reviewer)?.username ??
              "#" + r.reviewer}
          </div>
          <small>{formatServerDateTime(r.created_at, zone)}</small>
          <p style={{ whiteSpace: "pre-wrap" }}>{r.details}</p>
        </div>
      ))}
      <Modal
        open={!!preview}
        title={preview?.title}
        footer={null}
        onCancel={() => setPreview(undefined)}
      >
        <pre
          style={{
            whiteSpace: "pre-wrap",
            maxHeight: "55vh",
            overflow: "auto",
          }}
        >
          {preview?.text}
        </pre>
      </Modal>
    </Space>
  );
}
