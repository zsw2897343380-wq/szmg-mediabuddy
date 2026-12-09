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
  embedded = false,
}: {
  projectId: string;
  templateId: string;
  canEdit: boolean;
  onStart: (prompt: string) => void;
  busy: boolean;
  embedded?: boolean;
}) {
  const { t } = useTranslation();
  const { templates, loading, error, retry } = useProjectTemplates();
  const template = templates.find((item) => item.id === templateId);
  const content = loading ? (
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
  );
  if (embedded)
    return <section aria-label={t("projects.projectFiles")}>{content}</section>;
  return (
    <Collapse
      className={styles.notice}
      items={[
        { key: "guide", label: t("projects.projectFiles"), children: content },
      ]}
    />
  );
}
