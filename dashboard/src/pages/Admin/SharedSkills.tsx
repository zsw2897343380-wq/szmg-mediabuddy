import { uploadSkillArchive } from "../../api/modules/skillArchives";
import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  Form,
  Input,
  Modal,
  Space,
  Table,
  Tabs,
  Tag,
} from "antd";
import { useTranslation } from "react-i18next";
import SharedSkillIcon from "../../components/SharedSkillIcon";
import FileUploadButton from "../../components/FileUploadButton";
import { ResourceAvatarPicker } from "../../components/AvatarPicker";
import {
  sharedSkillsApi,
  type SharedSkill,
  type BuiltinSharedSkill,
} from "../../api/modules/sharedSkills";
import {
  sharedCategoriesApi,
  type SharedCategory,
} from "../../api/modules/sharedCategories";
import PageShell from "../../layouts/PageShell";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { userCan } from "../../utils/permissions";
import { apiErrorMessage } from "../../utils/apiError";
import CatalogImport from "../CapabilityCenter/CatalogImport";
import SharedCategoryFields from "../CapabilityCenter/SharedCategoryFields";
import { useSharedCategoryFilter } from "./useSharedCategoryFilter";
import SharedCategoryManager from "./SharedCategoryManager";

export default function SharedSkillsPage() {
  const { t } = useTranslation();
  const canManage = userCan(useCurrentUser(), "shared_skills_manage");
  const [entries, setEntries] = useState<SharedSkill[]>([]);
  const [builtins, setBuiltins] = useState<BuiltinSharedSkill[]>([]);
  const [categories, setCategories] = useState<SharedCategory[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const { categoryFilter, matchesCategory, clearCategory } =
    useSharedCategoryFilter(categories);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState("shared");
  const [refresh, setRefresh] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<{
    row: SharedSkill;
    builtin: boolean;
  } | null>(null);
  const [primary, setPrimary] = useState("");
  const [secondary, setSecondary] = useState("");
  const [published, setPublished] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [raw, setRaw] = useState("");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [replacement, setReplacement] = useState<File | null>(null);
  const reload = useCallback(() => setRefresh((v) => v + 1), []);

  useEffect(() => {
    if (!canManage) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    Promise.all([
      sharedSkillsApi.management(),
      sharedSkillsApi.builtins(),
      sharedCategoriesApi.list("skills"),
    ])
      .then(([skills, system, configured]) => {
        if (!cancelled) {
          setEntries(skills);
          setBuiltins(system);
          setCategories(configured);
        }
      })
      .catch((err) => {
        if (!cancelled)
          setError(apiErrorMessage(err, t("skills.loadFailed"), t));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canManage, refresh, t]);

  const edit = async (row: SharedSkill, builtin = false) => {
    if (saving) return;
    setError("");
    setSaving(true);
    try {
      const detail = builtin
        ? null
        : await sharedSkillsApi.managementDetail(row.slug);
      setRaw(detail?.raw ?? "");
      setAvatarFile(null);
      setReplacement(null);
      setPrimary(row.primary_category);
      setSecondary(row.category);
      setPublished(builtin || row.published);
      setSaveError("");
      setEditing({ row: detail ?? row, builtin });
    } catch (err) {
      setError(apiErrorMessage(err, t("skills.loadFailed"), t));
    } finally {
      setSaving(false);
    }
  };
  const save = async () => {
    if (!editing || saving) return;
    if (!primary.trim()) {
      setSaveError(t("sharedSkills.primaryRequired"));
      return;
    }
    setSaving(true);
    setSaveError("");
    try {
      const body = {
        primary_category: primary.trim(),
        category: secondary.trim(),
        published,
      };
      if (editing.builtin)
        await sharedSkillsApi.publishBuiltin(editing.row.slug, body);
      else if (replacement)
        await uploadSkillArchive(
          `/shared-skills/management/skills/${encodeURIComponent(
            editing.row.slug,
          )}/archive`,
          replacement,
          body,
        );
      else
        await sharedSkillsApi.updateListing(editing.row.slug, {
          ...body,
          ...(editing.row.archive_backed ? {} : { raw }),
        });
      if (avatarFile)
        await sharedSkillsApi.uploadAvatar(editing.row.slug, avatarFile);
      setEditing(null);
      reload();
    } catch (err) {
      setSaveError(apiErrorMessage(err, t("common.saveFailed"), t));
    } finally {
      setSaving(false);
    }
  };
  const toggle = async (row: SharedSkill) => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await sharedSkillsApi.updateListing(row.slug, {
        primary_category: row.primary_category,
        category: row.category,
        published: !row.published,
      });
      reload();
    } catch (err) {
      setError(apiErrorMessage(err, t("common.saveFailed"), t));
    } finally {
      setSaving(false);
    }
  };
  const rows = (tab === "builtin" ? builtins : entries)
    .filter(matchesCategory)
    .filter((row) =>
      [
        row.name,
        row.slug,
        row.description,
        row.category,
        row.primary_category,
      ].some((value) =>
        value.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    );

  return (
    <PageShell
      title={t("sharedSkills.title")}
      subtitle={t("sharedSkills.subtitle")}
      actions={
        canManage && (
          <Space wrap>
            <Button onClick={reload} disabled={loading}>
              {t("common.refresh")}
            </Button>
            <Button type="primary" onClick={() => setImportOpen(true)}>
              {t("sharedSkills.import")}
            </Button>
          </Space>
        )
      }
    >
      {!canManage ? (
        <Alert type="warning" message={t("common.noPermission")} />
      ) : (
        <>
          <Alert
            type="info"
            showIcon
            message={t("sharedSkills.lifecycleHint")}
            style={{ marginBottom: 16 }}
          />
          {error && (
            <Alert
              type="error"
              showIcon
              message={error}
              style={{ marginBottom: 16 }}
            />
          )}
          <Tabs
            activeKey={tab}
            onChange={(key) => {
              clearCategory();
              setTab(key);
            }}
            items={[
              { key: "shared", label: t("sharedSkills.catalog") },
              { key: "builtin", label: t("capabilityCenter.systemSkills") },
              { key: "categories", label: t("sharedCategories.title") },
            ]}
          />
          {tab === "categories" ? (
            <SharedCategoryManager
              kind="skills"
              categories={categories}
              onChange={reload}
            />
          ) : (
            <>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 12,
                  marginBottom: 16,
                }}
              >
                <Input.Search
                  aria-label={t("capabilityCenter.searchSkills")}
                  placeholder={t("capabilityCenter.searchSkills")}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  allowClear
                  style={{ maxWidth: 360 }}
                />
                {categoryFilter}
              </div>
              <Table<SharedSkill>
                rowKey="slug"
                dataSource={rows}
                loading={loading}
                scroll={{ x: 850 }}
                pagination={{ pageSize: 15, showSizeChanger: false }}
                columns={[
                  {
                    title: t("sharedSkills.skill"),
                    dataIndex: "name",
                    render: (_, row) => (
                      <Space size={8}>
                        <span
                          style={{
                            display: "inline-flex",
                            width: 32,
                            height: 32,
                            alignItems: "center",
                            justifyContent: "center",
                            borderRadius: 8,
                            overflow: "hidden",
                          }}
                        >
                          <SharedSkillIcon url={row.icon_url} size={32} />
                        </span>
                        <span>
                          <strong>{row.name}</strong>
                          <div>{row.slug}</div>
                        </span>
                      </Space>
                    ),
                  },
                  {
                    title: t("sharedSkills.source"),
                    dataIndex: "source",
                    render: (source) => t(`sharedSkills.${source}`),
                  },
                  {
                    title: t("sharedSkills.primaryCategory"),
                    dataIndex: "primary_category",
                    render: (value) =>
                      categories.find(
                        (item) =>
                          item.parent_id === null &&
                          item.category_key === value,
                      )?.name ?? value,
                  },
                  {
                    title: t("capabilityCenter.skillCategory"),
                    dataIndex: "category",
                    render: (value, row) =>
                      categories.find(
                        (item) =>
                          item.parent_id ===
                            categories.find(
                              (root) =>
                                root.parent_id === null &&
                                root.category_key === row.primary_category,
                            )?.category_id && item.category_key === value,
                      )?.name ??
                      (value || t("capabilityCenter.uncategorized")),
                  },
                  {
                    title: t("sharedSkills.status"),
                    dataIndex: "published",
                    render: (value) => (
                      <Tag color={value ? "green" : undefined}>
                        {t(
                          value
                            ? "sharedSkills.published"
                            : "sharedSkills.unpublished",
                        )}
                      </Tag>
                    ),
                  },
                  {
                    title: t("sharedSkills.actions"),
                    render: (_, row) => {
                      const existing = entries.some(
                        (entry) =>
                          entry.slug === row.slug && entry.source === "builtin",
                      );
                      const candidate = tab === "builtin" && !existing;
                      const conflict =
                        tab === "builtin" &&
                        (row as BuiltinSharedSkill).conflict;
                      return conflict ? (
                        <span>{t("sharedSkills.conflict")}</span>
                      ) : (
                        <Space>
                          <Button
                            disabled={saving}
                            onClick={() => edit(row, candidate)}
                          >
                            {t(
                              candidate
                                ? "sharedSkills.configurePublish"
                                : "common.edit",
                            )}
                          </Button>
                          {!candidate && (
                            <Button
                              disabled={saving}
                              onClick={() => void toggle(row)}
                            >
                              {t(
                                row.published
                                  ? "sharedSkills.unpublish"
                                  : "sharedSkills.publish",
                              )}
                            </Button>
                          )}
                        </Space>
                      );
                    },
                  },
                ]}
              />
              <CatalogImport
                open={importOpen}
                onClose={() => setImportOpen(false)}
                onImported={reload}
                categories={categories}
              />
              <Modal
                open={!!editing}
                title={editing?.row.name}
                onCancel={() => {
                  if (!saving) setEditing(null);
                }}
                footer={null}
                closable={!saving}
                maskClosable={!saving}
              >
                <Form
                  layout="vertical"
                  onFinish={() => void save()}
                  aria-label={t("sharedSkills.editListing")}
                >
                  {editing && (
                    <Form.Item
                      label={t("uploadControl.icon")}
                      help={t("uploadControl.saveHint")}
                    >
                      <ResourceAvatarPicker
                        key={`${editing.builtin}:${editing.row.slug}`}
                        imageUrl={editing.row.icon_url}
                        presets={[]}
                        disabled={saving}
                        onPick={(file) => setAvatarFile(file)}
                      />
                    </Form.Item>
                  )}
                  {!editing?.builtin && (
                    <>
                      <Form.Item
                        label={t("sharedSkills.content")}
                        htmlFor="shared-skill-content"
                        help={
                          editing?.row.archive_backed
                            ? t("sharedSkills.archiveContentHint")
                            : undefined
                        }
                      >
                        <Input.TextArea
                          id="shared-skill-content"
                          value={raw}
                          rows={12}
                          disabled={saving || !!replacement}
                          readOnly={editing?.row.archive_backed}
                          onChange={(event) => setRaw(event.target.value)}
                        />
                      </Form.Item>
                      <Form.Item
                        label={t("sharedSkills.replaceZip")}
                        htmlFor="shared-skill-zip"
                        help={t("sharedSkills.replaceZipHint")}
                      >
                        <FileUploadButton
                          inputId="shared-skill-zip"
                          label={t("sharedSkills.replaceZip")}
                          accept=".zip,application/zip"
                          disabled={saving}
                          maxSizeBytes={64 * 1024 * 1024}
                          onSelect={([file]) => {
                            setReplacement(file);
                            setSaveError("");
                          }}
                        />
                        {replacement && (
                          <Alert
                            type="info"
                            message={t("sharedSkills.replacementReady")}
                            description={replacement.name}
                            action={
                              <Button
                                onClick={() => setReplacement(null)}
                                disabled={saving}
                              >
                                {t("common.cancel")}
                              </Button>
                            }
                          />
                        )}
                      </Form.Item>
                    </>
                  )}
                  <SharedCategoryFields
                    categories={categories}
                    primary={primary}
                    secondary={secondary}
                    onPrimary={setPrimary}
                    onSecondary={setSecondary}
                    disabled={saving}
                  />
                  {!editing?.builtin && (
                    <Checkbox
                      checked={published}
                      onChange={(event) => setPublished(event.target.checked)}
                      disabled={saving}
                    >
                      {t("sharedSkills.published")}
                    </Checkbox>
                  )}
                  {saveError && (
                    <Alert
                      type="error"
                      showIcon
                      message={saveError}
                      style={{ marginTop: 12 }}
                    />
                  )}
                  <div style={{ marginTop: 20, textAlign: "right" }}>
                    <Button type="primary" htmlType="submit" loading={saving}>
                      {t(
                        editing?.builtin
                          ? "sharedSkills.publish"
                          : "common.save",
                      )}
                    </Button>
                  </div>
                </Form>
              </Modal>
            </>
          )}
        </>
      )}
    </PageShell>
  );
}
