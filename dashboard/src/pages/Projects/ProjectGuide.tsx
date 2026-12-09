import { Alert, Button, Collapse, Spin } from "antd";
import { useTranslation } from "react-i18next";
import { useProjectTemplates } from "./ProjectTemplates";
import ProjectTemplateFiles from "./ProjectTemplateFiles";
import styles from "./index.module.less";

export default function ProjectGuide({
  projectId,
  templateId,
  canEdit,
  onStart,
  busy,
}: {
  projectId: string;
  templateId: string;
  canEdit: boolean;
  onStart: (prompt: string) => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const { templates, loading, error, retry } = useProjectTemplates();
  const template = templates.find((item) => item.id === templateId);
  return (
    <Collapse
      className={styles.notice}
      items={[
        {
          key: "guide",
          label: t("projects.projectFiles"),
          children: loading ? (
            <Spin />
          ) : error || !template ? (
            <Alert
              type="error"
              message={t("projects.templateLoadFailed")}
              action={<Button onClick={retry}>{t("common.retry")}</Button>}
            />
          ) : (
            <>
              <p className={styles.muted}>{t("projects.projectFilesHint")}</p>
              <ProjectTemplateFiles
                template={template}
                projectId={projectId}
                canEdit={canEdit}
                onStart={onStart}
                busy={busy}
              />
            </>
          ),
        },
      ]}
    />
  );
}
