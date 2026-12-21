import { useEffect, useState } from "react";
import { Drawer, Spin, Alert } from "antd";
import { useTranslation } from "react-i18next";
import {
  projectEvents,
  type ProjectEvent,
} from "../../api/modules/projectEvents";
import type { ProjectPlan } from "../../api/modules/projectPlans";
import RevisionDialog from "../../components/RevisionDialog";
import DraftDiscussion from "./DraftDiscussion";
import { TaskWorkDialog } from "./TaskWork";
import Discussion from "./Discussion";

export default function EventDetail({
  project,
  row,
  close,
  changed,
}: {
  project: string;
  row: ProjectEvent;
  close: () => void;
  changed: () => void;
}) {
  const { t } = useTranslation();
  const [plan, setPlan] = useState<ProjectPlan>();
  const [failed, setFailed] = useState(false);
  const planId = row.category === "plan" ? row.target : row.plan_id;
  useEffect(() => {
    if (!planId) return;
    const ctrl = new AbortController();
    void projectEvents
      .plan(project, planId, ctrl.signal)
      .then((p) => {
        if (!ctrl.signal.aborted) setPlan(p);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [project, planId]);
  if (row.category === "task" || row.category === "review")
    return (
      <TaskWorkDialog
        project={project}
        thread={{
          thread_id: row.target,
          title: t("projectEvents." + row.action),
        }}
        initialTab={row.category === "review" ? "review" : "team"}
        refresh={changed}
        close={close}
      />
    );
  if (row.category === "file")
    return (
      <RevisionDialog
        id={row.target}
        project={project}
        close={close}
        changed={changed}
        revisionActions={(version, name) => (
          <DraftDiscussion
            project={project}
            asset={row.target}
            version={version}
            name={name}
          />
        )}
      />
    );
  return (
    <Drawer
      open
      title={
        plan?.title ||
        t(
          row.version_id
            ? "discussion.draft"
            : planId
            ? "discussion.plan"
            : "discussion.tab",
        )
      }
      onClose={close}
      width={row.version_id ? "100%" : 560}
      styles={{
        body: row.version_id
          ? { display: "flex", flexDirection: "column" }
          : {},
      }}
    >
      {failed ? (
        <Alert type="warning" message={t("projectEvents.unavailable")} />
      ) : planId && !plan ? (
        <Spin />
      ) : (
        <>
          {plan && (
            <>
              <b>{t("projectPlanning.status." + plan.status)}</b>
              <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {plan.description}
              </p>
            </>
          )}
          <Discussion
            project={project}
            kind={planId ? "plan" : row.version_id ? "version" : "project"}
            target={planId || row.version_id || project}
            review={!!row.version_id}
            thread={row.comment_id || undefined}
          />
        </>
      )}
    </Drawer>
  );
}
