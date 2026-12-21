import TaskReview from "./TaskReview";
import { useEffect, useState } from "react";
import {
  Button,
  Modal,
  Space,
  Input,
  Alert,
  Select,
  Spin,
  Popconfirm,
  Tabs,
  Typography,
} from "antd";
import { useTranslation } from "react-i18next";
import type { OctopThread } from "../../api/modules/octopThreads";
import { taskWorkApi, type TaskState } from "../../api/modules/projectWork";
import { apiErrorMessage } from "../../utils/apiError";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import { useServerTimezone } from "../../hooks/useServerTimezone";

interface WorkProps {
  project: string;
  thread: Pick<OctopThread, "thread_id" | "title">;
  refresh: () => void;
}
export default function TaskWork(props: WorkProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="small" onClick={() => setOpen(true)}>
        {t("projectWork.work")}
      </Button>
      {open && <TaskWorkDialog {...props} close={() => setOpen(false)} />}
    </>
  );
}
export function TaskWorkDialog({
  project,
  thread,
  refresh,
  close,
  initialTab,
}: WorkProps & { close: () => void; initialTab?: "team" | "review" }) {
  const { t } = useTranslation(),
    zone = useServerTimezone(),
    tid = thread.thread_id;
  const [state, setState] = useState<TaskState>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [lead, setLead] = useState<number | null>(null),
    [peers, setPeers] = useState<number[]>([]),
    [note, setNote] = useState(""),
    [brief, setBrief] = useState("");
  async function load() {
    const data = await taskWorkApi.get(project, tid);
    setState(data);
    setLead(data.lead);
    setPeers(data.collaborators);
    setNote("");
    setBrief(data.brief);
  }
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
  function submit(action: "assign" | "brief" | "leave") {
    if (!state) return;
    void run(async () => {
      await taskWorkApi.change(project, tid, {
        revision: state.revision,
        action,
        lead,
        collaborators: peers,
        note: action === "brief" ? brief : note,
      });
      if (action === "brief") await load();
      else {
        close();
        refresh();
      }
    });
  }
  const members =
    state?.members
      .filter((m) => m.role !== "viewer")
      .map((m) => ({
        value: m.user_id,
        label: m.display_name
          ? m.display_name + " · " + m.username
          : m.username,
      })) ?? [];
  const name = (id: number | null) =>
    members.find((m) => m.value === id)?.label ??
    (id ? "#" + id : t("projectWork.missing"));
  const team = state && (
    <Space direction="vertical" size="middle" style={{ width: "100%" }}>
      <Typography.Text type="secondary">
        {t("projectWork.author")} · {name(state.author)}
      </Typography.Text>
      {state.can_assign ? (
        <>
          <Alert type="info" message={t("projectWork.warn")} />
          <label>
            {t("projectWork.lead")}
            <Select
              aria-label={t("projectWork.lead")}
              style={{ width: "100%" }}
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder={t("projectWork.missing")}
              options={members}
              value={lead}
              onChange={(id) => {
                setLead(id ?? null);
                setPeers(peers.filter((v) => v !== id));
              }}
            />
          </label>
          <label>
            {t("projectWork.peers")}
            <Select
              aria-label={t("projectWork.peers")}
              mode="multiple"
              optionFilterProp="label"
              style={{ width: "100%" }}
              options={members.filter((m) => m.value !== lead)}
              value={peers}
              onChange={setPeers}
            />
          </label>
          <Input.TextArea
            rows={2}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("projectWork.handover")}
          />
          <Popconfirm
            title={t("projectWork.confirm")}
            description={t("projectWork.warn")}
            onConfirm={() => submit("assign")}
          >
            <Button type="primary" disabled={busy}>
              {t(
                state.lead && lead !== state.lead
                  ? "projectWork.transfer"
                  : "projectWork.assign",
              )}
            </Button>
          </Popconfirm>
        </>
      ) : (
        <>
          <div>
            {t("projectWork.lead")} · {name(lead)}
          </div>
          <div>
            {t("projectWork.peers")} · {peers.map(name).join(", ") || "—"}
          </div>
        </>
      )}
      {state.can_leave && (
        <Popconfirm
          title={t("projectWork.leaveHint")}
          onConfirm={() => submit("leave")}
        >
          <Button danger disabled={busy}>
            {t("projectWork.leave")}
          </Button>
        </Popconfirm>
      )}
      {!state.can_edit && (
        <Alert type="info" message={t("projectWork.readonly")} />
      )}
      <label>
        {t("projectWork.brief")}
        <Input.TextArea
          readOnly={!state.can_edit}
          rows={4}
          maxLength={2000}
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
        />
      </label>
      {state.can_edit && (
        <Button
          disabled={busy || brief === state.brief}
          onClick={() => submit("brief")}
        >
          {t("projectWork.saveBrief")}
        </Button>
      )}
    </Space>
  );
  useEffect(() => {
    void run(load);
  }, [project, tid]);
  return (
    <Modal
      width={620}
      open
      title={thread.title || t("projects.untitledTask")}
      footer={null}
      onCancel={() => !busy && close()}
      destroyOnClose
    >
      {error && (
        <Alert
          type="error"
          message={error}
          action={
            <Button onClick={() => void run(load)}>
              {t("projectWork.reload")}
            </Button>
          }
        />
      )}
      <Spin spinning={busy}>
        {state && (
          <Tabs
            defaultActiveKey={initialTab}
            items={[
              { key: "team", label: t("projectWork.people"), children: team },
              {
                key: "review",
                label: t("projectWork.review"),
                children: (
                  <TaskReview
                    project={project}
                    tid={tid}
                    state={state}
                    reload={load}
                    busy={busy}
                    run={run}
                  />
                ),
              },
              {
                key: "history",
                label: t("projectWork.history"),
                children: state.events.map((e) => (
                  <div
                    key={e.revision}
                    style={{ marginBottom: 16, overflowWrap: "anywhere" }}
                  >
                    <strong>
                      {e.actor} · {t("projectWork." + e.action)}
                    </strong>{" "}
                    <small>{formatServerDateTime(e.created_at, zone)}</small>
                    <div style={{ whiteSpace: "pre-wrap" }}>{e.details}</div>
                  </div>
                )),
              },
            ]}
          />
        )}
      </Spin>
    </Modal>
  );
}
