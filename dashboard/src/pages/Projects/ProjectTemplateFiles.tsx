import { useEffect, useState } from "react";
import { Alert, Button, Input, Select, Spin } from "antd";
import { Download } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ProjectTemplate } from "../../api/modules/projects";
import { workspaceApi } from "../../api/modules/workspace";
import Markdown from "../../components/Markdown/LazyMarkdown";
import styles from "./index.module.less";

export default function ProjectTemplateFiles({
  template,
  projectId,
  canEdit = false,
  onStart,
  busy,
}: {
  template: ProjectTemplate;
  projectId?: string;
  canEdit?: boolean;
  onStart?: (prompt: string) => void;
  busy?: boolean;
}) {
  const { t } = useTranslation();
  const [path, setPath] = useState(template.files[0]?.path ?? "");
  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState(false);
  const [revision, setRevision] = useState(0);
  const dirty = content !== savedContent;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    setSaveError(false);
    setSaved(false);
    const read = projectId
      ? workspaceApi
          .readWorkspaceFile(projectId, path)
          .then((file) => file.content)
      : Promise.resolve(
          template.files.find((file) => file.path === path)?.content ?? "",
        );
    void read
      .then((text) => {
        if (!cancelled) {
          setContent(text);
          setSavedContent(text);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, path, template, revision]);

  async function save() {
    if (!projectId || !canEdit) return;
    setSaving(true);
    setSaveError(false);
    try {
      await workspaceApi.createWorkspaceFile(projectId, path, content);
      setSavedContent(content);
      setSaved(true);
      setEditing(false);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  function download() {
    const blob = new Blob([content], {
      type: path.endsWith(".csv")
        ? "text/csv;charset=utf-8"
        : "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = path.split("/").pop() || "sample.md";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div>
      <div className={styles.toolbar}>
        <Select
          aria-label={t("projects.templateFiles")}
          className={styles.fileSelect}
          value={path}
          onChange={setPath}
          disabled={saving || dirty}
          options={template.files.map((file) => ({
            value: file.path,
            label: file.path,
          }))}
        />
        <Button
          icon={<Download size={14} />}
          onClick={download}
          disabled={loading || Boolean(error)}
        >
          {t("projects.downloadFile")}
        </Button>
        {projectId && canEdit && !loading && !error && (
          <Button
            onClick={() => setEditing(!editing)}
            disabled={dirty || saving}
          >
            {t(editing ? "projects.readFile" : "projects.editFile")}
          </Button>
        )}
      </div>
      {dirty && <p className={styles.muted}>{t("projects.unsavedFile")}</p>}
      {loading ? (
        <Spin />
      ) : error ? (
        <Alert
          type="error"
          showIcon
          message={t("projects.fileLoadFailed")}
          description={projectId ? t("projects.fileDeletedHint") : undefined}
          action={
            <Button onClick={() => setRevision((value) => value + 1)}>
              {t("common.retry")}
            </Button>
          }
        />
      ) : (
        <>
          {projectId && canEdit && editing ? (
            <>
              <Input.TextArea
                aria-label={t("projects.previewFile")}
                className={styles.fileEditor}
                value={content}
                onChange={(event) => {
                  setContent(event.target.value);
                  setSaved(false);
                }}
                disabled={saving}
                autoSize={{ minRows: 12, maxRows: 24 }}
              />
              <div className={styles.fileActions}>
                <Button
                  onClick={() => {
                    setContent(savedContent);
                    setSaveError(false);
                  }}
                  disabled={!dirty || saving}
                >
                  {t("projects.discardFile")}
                </Button>
                <Button
                  type="primary"
                  onClick={() => void save()}
                  loading={saving}
                  disabled={!dirty}
                >
                  {t("projects.saveFile")}
                </Button>
              </div>
              {saveError && (
                <Alert type="error" message={t("projects.fileSaveFailed")} />
              )}
            </>
          ) : (
            <div className={styles.filePreview}>
              {path.endsWith(".md") ? (
                <Markdown content={content} />
              ) : (
                <pre>{content}</pre>
              )}
            </div>
          )}
          {saved && <p role="status">{t("projects.fileSaved")}</p>}
        </>
      )}
      <h3 className={styles.sectionTitle}>{t("projects.starterTask")}</h3>
      <p className={styles.starter}>{template.starter}</p>
      {onStart && (
        <Button
          onClick={() => onStart(template.starter)}
          disabled={busy || dirty || saving}
        >
          {t("projects.startExample")}
        </Button>
      )}
    </div>
  );
}
