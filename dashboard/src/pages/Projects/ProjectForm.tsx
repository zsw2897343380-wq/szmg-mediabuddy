import { useEffect, useRef, useState } from "react";
import { Alert, Button, Drawer, Form, Input, Select, Space } from "antd";
import { useTranslation } from "react-i18next";
import {
  projectsApi,
  type ProjectSettings,
  type ProjectTemplate,
} from "../../api/modules/projects";
import { skillPackagesApi } from "../../api/modules/skillPackages";
import type { OctopAgent } from "../../context/AgentContext";
import { useAgentFormResources } from "../../hooks/useAgentFormResources";
import { useIsMobile } from "../../hooks/useIsMobile";
import {
  ResourceVisibilityFormItem,
  type ResourceVisibilityValue,
} from "../../components/ResourceVisibilityFields";
import ExpertComposerDefaultsFields from "../Experts/components/ExpertComposerDefaultsFields";
import {
  buildModelSelectOptions,
  defaultModelToForm,
} from "../../utils/modelOptions";
import { apiErrorMessage } from "../../utils/apiError";
import styles from "./index.module.less";
import type { ProjectConfigField } from "./ProjectWorkbench";

export default function ProjectForm({
  project,
  template,
  initialField,
  onClose,
  onSaved,
}: {
  project?: OctopAgent | null;
  template?: ProjectTemplate | null;
  initialField?: ProjectConfigField;
  onClose: () => void;
  onSaved: (project: OctopAgent) => void;
}) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [form] = Form.useForm<ProjectSettings>();
  const accessSection = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [packages, setPackages] = useState<{ id: string; name: string }[]>([]);
  const [packagesLoading, setPackagesLoading] = useState(true);
  const [packagesError, setPackagesError] = useState(false);
  const [audience, setAudience] = useState<ResourceVisibilityValue>({
    visibility: project?.visibility ?? "owner",
    groupIds: project?.group_ids ?? [],
  });
  const { models, modelsLoading } = useAgentFormResources(true);

  useEffect(() => {
    let cancelled = false;
    void skillPackagesApi
      .list()
      .then((rows) => {
        if (!cancelled) setPackages(rows);
      })
      .catch(() => {
        if (!cancelled) setPackagesError(true);
      })
      .finally(() => {
        if (!cancelled) setPackagesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save(values: ProjectSettings) {
    setSaving(true);
    setError("");
    try {
      const body: ProjectSettings = {
        ...values,
        ...(!project && template ? { project_template_id: template.id } : {}),
        name: values.name.trim(),
        default_model: values.default_model || null,
        visibility: audience.visibility,
        group_ids: audience.visibility === "groups" ? audience.groupIds : [],
      };
      const result = project
        ? await projectsApi.update(project.agent_id, body)
        : await projectsApi.create(body);
      onSaved(result);
    } catch (err) {
      setError(apiErrorMessage(err, t("projects.saveFailed"), t));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      open
      title={t(project ? "projects.configure" : "projects.create")}
      width={isMobile ? "100%" : 540}
      onClose={saving ? undefined : onClose}
      afterOpenChange={(open) => {
        if (!open || !initialField) return;
        if (initialField === "access")
          accessSection.current?.scrollIntoView({ block: "center" });
        else form.scrollToField(initialField, { block: "center", focus: true });
      }}
      maskClosable={!saving}
      closable={!saving}
      footer={
        <Space className={styles.formActions}>
          <Button onClick={onClose} disabled={saving}>
            {t("common.cancel")}
          </Button>
          <Button
            type="primary"
            htmlType="submit"
            form="project-settings"
            loading={saving}
          >
            {t("common.save")}
          </Button>
        </Space>
      }
    >
      <Form
        id="project-settings"
        name="project-settings"
        form={form}
        layout="vertical"
        onFinish={(values) => void save(values)}
        scrollToFirstError={{ focus: true }}
        disabled={saving}
        initialValues={{
          name: project?.name ?? template?.name ?? "",
          description: project?.description ?? template?.description ?? "",
          system_prompt: project?.system_prompt ?? template?.instructions ?? "",
          default_model: defaultModelToForm(project?.default_model),
          knowledge_base_ids: project?.knowledge_base_ids ?? [],
          mcp_servers: project?.mcp_servers ?? [],
          skill_package_ids: project?.skill_package_ids ?? [],
        }}
      >
        {!project && template && (
          <Alert
            type="info"
            showIcon
            message={template.name}
            description={t("projects.templateIncluded")}
            className={styles.notice}
          />
        )}
        {error && (
          <Alert
            type="error"
            showIcon
            message={error}
            className={styles.notice}
          />
        )}
        <Form.Item
          name="name"
          label={t("projects.name")}
          validateTrigger="onBlur"
          rules={[
            {
              required: true,
              whitespace: true,
              message: t("projects.nameRequired"),
            },
          ]}
        >
          <Input autoFocus maxLength={100} />
        </Form.Item>
        <Form.Item name="description" label={t("projects.description")}>
          <Input.TextArea rows={2} maxLength={1000} />
        </Form.Item>
        <Form.Item
          name="system_prompt"
          label={t("projects.instructions")}
          extra={t("projects.instructionsHint")}
        >
          <Input.TextArea
            rows={6}
            placeholder={t("projects.instructionsPlaceholder")}
          />
        </Form.Item>
        <Form.Item name="default_model" label={t("experts.defaultModelLabel")}>
          <Select
            loading={modelsLoading}
            showSearch
            optionFilterProp="label"
            options={buildModelSelectOptions(
              models,
              t("experts.defaultModelAuto"),
            )}
          />
        </Form.Item>
        <div ref={accessSection}>
          <ResourceVisibilityFormItem
            allowOwner
            visibility={audience.visibility}
            groupIds={audience.groupIds}
            onChange={setAudience}
            label={t("projects.access")}
            extra={t("projects.accessHint")}
          />
        </div>
        <h3 className={styles.sectionTitle}>{t("projects.resources")}</h3>
        <p className={styles.muted}>{t("projects.resourcesHint")}</p>
        <ExpertComposerDefaultsFields agentId={project?.agent_id} />
        <Form.Item
          name="skill_package_ids"
          label={t("experts.skillPackagesLabel")}
          extra={packagesError ? t("projects.resourcesFailed") : undefined}
        >
          <Select
            mode="multiple"
            allowClear
            showSearch
            optionFilterProp="label"
            loading={packagesLoading}
            options={packages.map((pack) => ({
              value: pack.id,
              label: pack.name,
            }))}
          />
        </Form.Item>
      </Form>
    </Drawer>
  );
}
