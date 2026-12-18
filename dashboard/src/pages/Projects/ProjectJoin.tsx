import { useEffect, useState } from "react";
import { Button, Alert, Spin, Typography } from "antd";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { projectsApi, type Invitation } from "../../api/modules/projects";
import { useAgent } from "../../context/AgentContext";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import styles from "./Invitation.module.less";

export default function ProjectJoin() {
  const { projectId: id = "" } = useParams();
  const token = useLocation().hash.slice(1);
  const { t } = useTranslation();
  const { refresh } = useAgent();
  const navigate = useNavigate();
  const zone = useServerTimezone();
  const [info, setInfo] = useState<Invitation>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    setFailed(false);
    setInfo(undefined);
    void projectsApi
      .invitation(id, token, "preview", ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) setInfo(data);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [id, token]);
  async function join() {
    setBusy(true);
    try {
      const result = await projectsApi.invitation(id, token, "join");
      setInfo(result);
      if (result.state === "joined") void refresh({ force: true });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className={styles.stage}>
      <section className={styles.card}>
        <Typography.Text type="secondary">
          {t("projectInvite.title")}
        </Typography.Text>
        {failed ? (
          <Alert type="error" message={t("projectInvite.invalid")} />
        ) : !info ? (
          <Spin />
        ) : (
          <>
            <div>{t("projectInvite.source", { name: info.inviter })}</div>
            <h2>{info.project_name}</h2>
            <div className={styles.line}>
              {t("projectInvite.role")}
              <strong>{t("projectMembers." + info.role)}</strong>
            </div>
            <div className={styles.line}>
              {t("projectInvite.members")}
              <span>{info.member_count}</span>
            </div>
            <div className={styles.line}>
              {t("projectInvite.expires")}
              <span>{formatServerDateTime(info.expires_at, zone)}</span>
            </div>
            {info.state === "joined" ? (
              <>
                <Alert type="success" message={t("projectInvite.joined")} />
                <Button
                  type="primary"
                  onClick={() =>
                    navigate("/projects/" + encodeURIComponent(id), {
                      replace: true,
                    })
                  }
                >
                  {t("projectInvite.open")}
                </Button>
              </>
            ) : (
              <Button type="primary" loading={busy} onClick={() => void join()}>
                {t("projectInvite.join")}
              </Button>
            )}
          </>
        )}
      </section>
    </main>
  );
}
