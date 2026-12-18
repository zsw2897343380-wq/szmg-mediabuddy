import { useState } from "react";
import { App, Button, Select, Popconfirm, Input, Typography } from "antd";
import { Link2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  projectsApi,
  type Invitation,
  type JoinMode,
} from "../../api/modules/projects";
import { routerBasename } from "../../utils/publicUrl";
import { copyText } from "../../utils/copyText";
import { apiErrorMessage } from "../../utils/apiError";
import styles from "./Invitation.module.less";

export default function InvitationLinks({ id }: { id: string }) {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const [role, setRole] = useState<Invitation["role"]>("viewer");
  const [mode, setMode] = useState<JoinMode>("approval");
  const [busy, setBusy] = useState(false);
  const [fallback, setFallback] = useState("");
  async function run(revoke: boolean) {
    if (busy) return;
    setBusy(true);
    setFallback("");
    try {
      if (revoke) {
        await projectsApi.revokeLinks(id);
        message.success(t("projectInvite.done"));
        return;
      }
      const { token } = await projectsApi.createLink(id, role, mode);
      const link = new URL(
        (routerBasename() ?? "") +
          "/projects/join/" +
          encodeURIComponent(id) +
          "#" +
          token,
        window.location.origin,
      ).href;
      if (await copyText(link)) message.success(t("projectInvite.copied"));
      else {
        setFallback(link);
        message.error(t("common.copyFailed"));
      }
    } catch (e) {
      message.error(apiErrorMessage(e, t("projects.operationFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.links}>
      <div className={styles.line}>
        <span>{t("projectInvite.mode")}</span>
        <Select
          aria-label={t("projectInvite.mode")}
          variant="borderless"
          value={mode}
          disabled={busy}
          onChange={setMode}
          options={[
            { value: "approval", label: t("projectApply.mode") },
            { value: "direct", label: t("projectInvite.direct") },
          ]}
        />
      </div>
      <div className={styles.line}>
        <span>{t("projectInvite.role")}</span>
        <Select
          aria-label={t("projectInvite.role")}
          variant="borderless"
          value={role}
          disabled={busy}
          onChange={setRole}
          options={["viewer", "editor"].map((value) => ({
            value,
            label: t("projectMembers." + value),
          }))}
        />
      </div>
      <Typography.Text type="secondary">
        {t("projectInvite.warning")}
      </Typography.Text>
      {fallback && (
        <Input readOnly value={fallback} onFocus={(e) => e.target.select()} />
      )}
      <div className={styles.line}>
        <Popconfirm
          title={t("projectInvite.confirm")}
          onConfirm={() => run(true)}
          okText={t("common.confirm")}
          cancelText={t("common.cancel")}
        >
          <Button type="text" disabled={busy}>
            {t("projectInvite.revoke")}
          </Button>
        </Popconfirm>
        <Button
          icon={<Link2 size={15} />}
          loading={busy}
          onClick={() => void run(false)}
        >
          {t("projectInvite.copy")}
        </Button>
      </div>
    </section>
  );
}
