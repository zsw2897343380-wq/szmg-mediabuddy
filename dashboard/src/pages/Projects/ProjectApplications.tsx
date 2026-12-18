import { useCallback, useEffect, useState } from "react";
import { Alert, App, Avatar, Button, Popconfirm, Spin } from "antd";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  projectsApi,
  type ProjectApplication,
} from "../../api/modules/projects";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import styles from "./ProjectMembers.module.less";

export default function ProjectApplications({
  id,
  onApproved,
}: {
  id: string;
  onApproved: () => void;
}) {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const zone = useServerTimezone();
  const [items, setItems] = useState<ProjectApplication[]>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((x) => x + 1), []);
  useEffect(() => {
    const ctrl = new AbortController();
    setFailed(false);
    void projectsApi
      .applications(id, ctrl.signal)
      .then((rows) => {
        if (!ctrl.signal.aborted) setItems(rows);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [id, revision]);
  async function review(
    row: ProjectApplication,
    decision: "approve" | "reject",
  ) {
    setBusy(true);
    try {
      await projectsApi.review(id, row, decision);
      message.success(
        t(
          decision === "approve"
            ? "projectReview.approved"
            : "projectReview.rejected",
        ),
      );
      if (decision === "approve") onApproved();
    } catch {
      message.error(t("projects.operationFailed"));
    } finally {
      setBusy(false);
      reload();
    }
  }
  return (
    <section>
      <div className={styles.invite}>
        <strong>
          {t("projectReview.title")} · {items?.length ?? 0}
        </strong>
        <Button
          type="text"
          size="small"
          disabled={busy}
          aria-label={t("projectReview.refresh")}
          icon={<RefreshCw size={14} />}
          onClick={reload}
        />
      </div>
      {failed ? (
        <Alert type="error" message={t("projects.loadFailed")} />
      ) : !items ? (
        <Spin />
      ) : !items.length ? (
        <p className={styles.hint}>{t("projectReview.empty")}</p>
      ) : (
        <ul className={styles.list}>
          {items.map((row) => (
            <li key={row.user_id}>
              <Avatar>{(row.display_name || row.username).slice(0, 1)}</Avatar>
              <div className={styles.identity}>
                <strong>{row.display_name || row.username}</strong>
                <small>
                  {row.display_name && row.username + " · "}
                  {t("projectMembers." + row.role)} ·{" "}
                  {formatServerDateTime(row.requested_at, zone)}
                </small>
              </div>
              <Popconfirm
                title={t("projectReview.confirm", { name: row.username })}
                okText={t("projectReview.reject")}
                cancelText={t("common.cancel")}
                onConfirm={() => review(row, "reject")}
              >
                <Button size="small" disabled={busy}>
                  {t("projectReview.reject")}
                </Button>
              </Popconfirm>
              <Button
                type="primary"
                size="small"
                disabled={busy}
                onClick={() => void review(row, "approve")}
              >
                {t("projectReview.approve")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
