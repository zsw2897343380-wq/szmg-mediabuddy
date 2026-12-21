import { useEffect, useState } from "react";
import { Button, Spin } from "antd";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  projectPlansApi,
  type PlanChangeRef,
  type PlanPreview,
  type ProjectPlanContent,
} from "../../../api/modules/projectPlans";
import { projectsApi, type ProjectMember } from "../../../api/modules/projects";
import { apiErrorMessage, parseApiError } from "../../../utils/apiError";
import styles from "./PlanChangeCard.module.less";

const fields = [
  "title",
  "description",
  "assignee_id",
  "due_date",
  "status",
] as const;
const labels = {
  title: "itemTitle",
  description: "description",
  assignee_id: "assignee",
  due_date: "dueDate",
  status: "itemStatus",
};

export default function PlanChangeCard({ change }: { change: PlanChangeRef }) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<PlanPreview>();
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { project_id, change_id } = change;
  useEffect(() => {
    const ctrl = new AbortController();
    void Promise.all([
      projectPlansApi.preview({ project_id, change_id }, ctrl.signal),
      projectsApi.members(project_id, ctrl.signal),
    ])
      .then(([data, rows]) => {
        if (ctrl.signal.aborted) return;
        setPreview(data);
        setMembers(rows);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setResult("closed");
      });
    return () => ctrl.abort();
  }, [project_id, change_id]);

  async function decide(apply: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (apply) await projectPlansApi.confirm(change);
      else await projectPlansApi.cancel(change);
      setResult(apply ? "published" : "discarded");
    } catch (e) {
      const code = parseApiError(e)?.code;
      if (code === "NOT_FOUND") setResult("closed");
      else if (code === "CONFIG_CONFLICT")
        setPreview((p) => p && { ...p, stale: true });
      else setError(apiErrorMessage(e, t("projects.operationFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  const link = (
    <Link
      to={"/projects/" + encodeURIComponent(project_id)}
      state={{ projectTab: "plans" }}
    >
      {t("projectPlanning.openPlans")}
    </Link>
  );
  if (result)
    return (
      <div className={styles.card} role="status">
        {t("projectPlanning." + result)} · {link}
      </div>
    );
  if (!preview) return <Spin size="small" />;
  const { before, after, stale } = preview;
  const invalid =
    after.assignee_id != null &&
    !members.some(
      (m) => m.user_id === after.assignee_id && m.role !== "viewer",
    );
  function display(p: ProjectPlanContent, k: (typeof fields)[number]) {
    if (k === "status") return t("projectPlanning.status." + p.status);
    if (k === "assignee_id") {
      if (!p.assignee_id) return t("projectPlanning.unassigned");
      const m = members.find((x) => x.user_id === p.assignee_id);
      return m
        ? m.display_name
          ? m.display_name + " (@" + m.username + ")"
          : m.username
        : t("projectPlanning.former");
    }
    return p[k] || "—";
  }
  return (
    <section className={styles.card}>
      <div className={styles.meta}>
        {preview.project_name} ·{" "}
        {t(
          before
            ? "projectPlanning.pendingUpdate"
            : "projectPlanning.pendingCreate",
        )}
      </div>
      <strong>{before?.title ?? after.title}</strong>
      <dl>
        {fields
          .filter((k) =>
            before
              ? before[k] !== after[k]
              : k !== "title" && Boolean(after[k]),
          )
          .map((k) => (
            <div key={k}>
              <dt>{t("projectPlanning." + labels[k])}</dt>
              <dd>
                {before && <del>{display(before, k)}</del>}
                <span>{display(after, k)}</span>
              </dd>
            </div>
          ))}
      </dl>
      <div className={styles.meta}>{t("projectPlanning.visibility")}</div>
      {(error || stale || invalid) && (
        <div role="alert">
          {stale
            ? t("projectPlanning.stale")
            : invalid
            ? t("projectPlanning.missingMember")
            : error}
        </div>
      )}
      <footer>
        <Button
          type="primary"
          disabled={busy || stale || invalid}
          onClick={() => void decide(true)}
        >
          {t("projectPlanning.apply")}
        </Button>
        <Button disabled={busy} onClick={() => void decide(false)}>
          {t("projectPlanning.discard")}
        </Button>
        {link}
      </footer>
    </section>
  );
}
