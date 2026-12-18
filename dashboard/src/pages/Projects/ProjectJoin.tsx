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
  const waiting = info?.state === "pending";
  useEffect(() => {
    if (!waiting) return;
    const ctrl = new AbortController();
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void projectsApi
        .invitation(id, token, "preview", ctrl.signal)
        .then((data) => {
          if (ctrl.signal.aborted) return;
          setFailed(false);
          setInfo(data);
          if (data.state === "joined") void refresh({ force: true });
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setFailed(true);
        });
    }, 5000);
    return () => {
      ctrl.abort();
      window.clearInterval(timer);
    };
  }, [id, token, waiting, refresh]);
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
    <div className={styles.stage}>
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
            {info.state === "rejected" ? (
              <Alert
                type="warning"
                showIcon
                message={t("projectReview.declined")}
              />
            ) : waiting ? (
              <Alert type="info" showIcon message={t("projectApply.pending")} />
            ) : info.state === "joined" ? (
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
              <>
                {info.mode === "approval" && (
                  <Typography.Text type="secondary">
                    {t("projectApply.hint")}
                  </Typography.Text>
                )}
                <Button
                  type="primary"
                  loading={busy}
                  onClick={() => void join()}
                >
                  {t(
                    info.mode === "approval"
                      ? "projectApply.action"
                      : "projectInvite.join",
                  )}
                </Button>
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}
