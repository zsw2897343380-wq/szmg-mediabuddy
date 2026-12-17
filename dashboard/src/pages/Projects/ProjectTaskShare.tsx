import { useState } from "react";
import {
  Alert,
  App,
  Button,
  Modal,
  Radio,
  Select,
  Space,
  Typography,
} from "antd";
import { Link2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { projectsApi, type ProjectMember } from "../../api/modules/projects";
import {
  octopThreadsApi,
  type OctopThread,
} from "../../api/modules/octopThreads";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { apiErrorMessage } from "../../utils/apiError";
import { copyText } from "../../utils/copyText";
import styles from "./index.module.less";

export default function ProjectTaskShare({
  projectId,
  thread,
  disabled,
  onChange,
}: {
  projectId: string;
  thread: OctopThread;
  disabled: boolean;
  onChange: (shared: boolean, ids: number[]) => void;
}) {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const user = useCurrentUser();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [error, setError] = useState("");
  const [scope, setScope] = useState<"private" | "selected" | "all">("private");
  const [ids, setIds] = useState<number[]>([]);
  const count = thread.recipient_ids?.length ?? 0;
  const tid = thread.thread_id;
  async function show() {
    setIds(thread.recipient_ids ?? []);
    setScope(count ? "selected" : thread.contributed ? "all" : "private");
    setError("");
    setMembers([]);
    setOpen(true);
    try {
      setMembers(
        (await projectsApi.members(projectId)).filter(
          (m) => m.user_id !== user?.id,
        ),
      );
    } catch (e) {
      setError(apiErrorMessage(e, t("projects.loadFailed"), t));
    }
  }
  async function save() {
    setSaving(true);
    try {
      if (scope === "selected")
        await projectsApi.shareTask(projectId, tid, ids);
      else
        await octopThreadsApi.patch(projectId, tid, {
          contributed: scope === "all",
        });
      onChange(scope !== "private", scope === "selected" ? ids : []);
      setOpen(false);
    } catch (e) {
      setError(apiErrorMessage(e, t("projects.operationFailed"), t));
    } finally {
      setSaving(false);
    }
  }
  async function copy() {
    const link = new URL(
      "/chat/" + encodeURIComponent(projectId) + "/" + encodeURIComponent(tid),
      window.location.origin,
    );
    if (await copyText(link.href)) message.success(t("common.copied"));
    else message.error(t("common.copyFailed"));
  }
  return (
    <>
      <Button
        size="small"
        className={styles.taskAction}
        disabled={disabled}
        onClick={() => void show()}
      >
        {count
          ? t("projectSharing.count", { count })
          : t("projectSharing.title")}
      </Button>
      <Modal
        width={460}
        open={open}
        title={t("projectSharing.title")}
        onCancel={() => !saving && setOpen(false)}
        footer={
          <Space>
            <Button
              type="text"
              icon={<Link2 size={15} />}
              onClick={() => void copy()}
            >
              {t("common.copyLink")}
            </Button>
            <Button disabled={saving} onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="primary"
              loading={saving}
              disabled={scope === "selected" && !ids.length}
              onClick={() => void save()}
            >
              {t("projectSharing.save")}
            </Button>
          </Space>
        }
      >
        <Space direction="vertical" size="middle" style={{ width: "100%" }}>
          <Typography.Text strong>{thread.title}</Typography.Text>
          <Radio.Group
            aria-label={t("projectSharing.scope")}
            value={scope}
            onChange={(e) => setScope(e.target.value)}
          >
            {(["private", "selected", "all"] as const).map((v) => (
              <Radio key={v} value={v}>
                {t("projectSharing." + v)}
              </Radio>
            ))}
          </Radio.Group>
          {scope === "selected" && (
            <Select
              style={{ width: "100%" }}
              mode="multiple"
              placeholder={t("projectSharing.pick")}
              optionFilterProp="label"
              value={ids}
              onChange={setIds}
              options={members.map((m) => ({
                value: m.user_id,
                label: m.display_name
                  ? m.display_name + " · " + m.username
                  : m.username,
              }))}
            />
          )}
          <Typography.Text type="secondary">
            {t("projectSharing.hint")}
          </Typography.Text>
          {error && <Alert type="error" message={error} />}
        </Space>
      </Modal>
    </>
  );
}
