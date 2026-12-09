import { useEffect, useRef, useState } from "react";
import { Alert, Button, Spin } from "antd";
import { BookOpen, FolderOpen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { projectsApi, type ProjectTemplate } from "../../api/modules/projects";
import {
  OctopCard,
  OctopCardGrid,
  OctopCardHeader,
  OctopCardIcon,
  OctopCardTitleBlock,
  OctopCardName,
  OctopCardDesc,
  OctopCardFooter,
  OctopCardHint,
} from "../../components/OctopCard";
import ProjectTemplateFiles from "./ProjectTemplateFiles";
import styles from "./index.module.less";

export function useProjectTemplates() {
  const { i18n } = useTranslation();
  const [templates, setTemplates] = useState<ProjectTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    void projectsApi
      .templates(controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setTemplates(rows);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [i18n.language, revision]);
  return {
    templates,
    loading,
    error,
    retry: () => setRevision((value) => value + 1),
  };
}

export default function ProjectTemplates({
  onCreate,
}: {
  onCreate?: (template: ProjectTemplate) => void;
}) {
  const { t } = useTranslation();
  const { templates, loading, error, retry } = useProjectTemplates();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const preview = useRef<HTMLElement>(null);
  const invoker = useRef<HTMLElement | null>(null);
  const selected = templates.find((item) => item.id === selectedId);
  useEffect(() => {
    if (selectedId) preview.current?.focus();
  }, [selectedId]);

  return (
    <section
      className={styles.templateSection}
      aria-label={t("projects.templateTitle")}
    >
      <h2 className={styles.sectionTitle}>{t("projects.templateTitle")}</h2>
      <p className={styles.muted}>{t("projects.templateHint")}</p>
      {loading ? (
        <Spin />
      ) : error ? (
        <Alert
          type="error"
          showIcon
          message={t("projects.templateLoadFailed")}
          action={<Button onClick={retry}>{t("common.retry")}</Button>}
        />
      ) : (
        <>
          <OctopCardGrid>
            {templates.map((template) => (
              <OctopCard
                key={template.id}
                clickable
                aria-label={template.name}
                onClick={(event) => {
                  invoker.current = event.currentTarget;
                  setSelectedId(template.id);
                }}
              >
                <OctopCardHeader centered>
                  <OctopCardIcon>
                    {template.id === "getting-started" ? (
                      <BookOpen size={22} />
                    ) : (
                      <FolderOpen size={22} />
                    )}
                  </OctopCardIcon>
                  <OctopCardTitleBlock>
                    <OctopCardName>{template.name}</OctopCardName>
                  </OctopCardTitleBlock>
                </OctopCardHeader>
                <OctopCardDesc>{template.description}</OctopCardDesc>
                <OctopCardFooter>
                  <OctopCardHint>{t("projects.previewTemplate")}</OctopCardHint>
                </OctopCardFooter>
              </OctopCard>
            ))}
          </OctopCardGrid>
          {selected && (
            <section
              ref={preview}
              tabIndex={-1}
              className={styles.templatePreview}
              aria-label={selected.name}
            >
              <div className={styles.toolbar}>
                <h2 className={styles.sectionTitle}>{selected.name}</h2>
                <div className={styles.actions}>
                  <Button
                    onClick={() => {
                      setSelectedId(null);
                      invoker.current?.focus();
                    }}
                  >
                    {t("projects.closePreview")}
                  </Button>
                  {onCreate && (
                    <Button type="primary" onClick={() => onCreate(selected)}>
                      {t("projects.useTemplate")}
                    </Button>
                  )}
                </div>
              </div>
              <p className={styles.muted}>{t("projects.previewOnly")}</p>
              <ProjectTemplateFiles
                key={`${selected.id}-${selected.locale}`}
                template={selected}
              />
            </section>
          )}
        </>
      )}
    </section>
  );
}
