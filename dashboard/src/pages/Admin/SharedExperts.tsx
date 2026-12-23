import { lazy, Suspense, useCallback, useEffect, useState } from "react";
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
import { useSearchParams } from "react-router-dom";
import {
  publishedExpertsApi,
  type ManagedExpert,
  type BuiltinExpertCandidate,
} from "../../api/modules/publishedExperts";
import {
  sharedCategoriesApi,
  type SharedCategory,
} from "../../api/modules/sharedCategories";
import { useAgent } from "../../context/AgentContext";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { userCan } from "../../utils/permissions";
import { apiErrorMessage } from "../../utils/apiError";
import PageShell from "../../layouts/PageShell";
import SharedCategoryFields from "../CapabilityCenter/SharedCategoryFields";
import { useSharedCategoryFilter } from "./useSharedCategoryFilter";
import SharedCategoryManager from "./SharedCategoryManager";
import { ResourceAvatarPicker } from "../../components/AvatarPicker";
import { ExpertIcon } from "../Experts/components/iconForName";

import { request } from "../../api/request";
import type { CreateFromTemplateSource } from "../Experts/components/CreateFromExpertDrawer";
import type { ExpertSummary } from "../Experts/components/ExpertCard";

const CreateFromExpertDrawer = lazy(
  () => import("../Experts/components/CreateFromExpertDrawer"),
);

type Row = {
  key: string;
  name: string;
  description: string;
  primary_category: string;
  category: string;
  published: boolean;
  listing?: ManagedExpert;
  agentId?: string;
  templateId?: string;
  icon_url?: string | null;
};

export default function SharedExpertsPage() {
  const { t, i18n } = useTranslation();
  const [source, setSource] = useState<CreateFromTemplateSource | null>(null);
  const user = useCurrentUser();
  const canManage = userCan(user, "shared_experts_manage");
  const { agents } = useAgent();
  const [params] = useSearchParams();
  const sourceAgent = params.get("agent");
  const [entries, setEntries] = useState<ManagedExpert[]>([]);
  const [builtins, setBuiltins] = useState<BuiltinExpertCandidate[]>([]);
  const [categories, setCategories] = useState<SharedCategory[]>([]);
  const [tab, setTab] = useState(sourceAgent ? "mine" : "shared");
  const { categoryFilter, matchesCategory, clearCategory } =
    useSharedCategoryFilter(categories);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<Row | null>(null);
  const [archive, setArchive] = useState<File | null>(null);
  const [prompt, setPrompt] = useState("");
  const creating =
    !!editing && !editing.listing && !editing.agentId && !editing.templateId;
  const [primary, setPrimary] = useState("");
  const [category, setCategory] = useState("");
  const [published, setPublished] = useState(true);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [files, setFiles] = useState<{ name: string; content: string }[]>([]);
  const [selectedFile, setSelectedFile] = useState("");
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    if (!canManage) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    Promise.all([
      publishedExpertsApi.management(),
      publishedExpertsApi.builtins(),
      sharedCategoriesApi.list("experts"),
    ])
      .then(([shared, system, configured]) => {
        if (!cancelled) {
          setEntries(shared);
          setBuiltins(system);
          setCategories(configured);
        }
      })
      .catch((err) => {
        if (!cancelled)
          setError(apiErrorMessage(err, t("experts.loadFailed"), t));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canManage, revision, t]);

  const ownAgents = agents.filter((agent) => agent.user_id === user?.id);
  const rows: Row[] =
    tab === "shared"
      ? entries.map((entry) => ({
          ...entry,
          key: entry.id,
          listing: entry,
        }))
      : tab === "builtin"
      ? builtins.map((builtin) => ({
          ...builtin,
          key: builtin.template_id,
          templateId: builtin.template_id,
          listing: entries.find((entry) => entry.id === builtin.listing_id),
        }))
      : ownAgents
          .filter((agent) => !sourceAgent || agent.agent_id === sourceAgent)
          .map((agent) => {
            const listing = entries.find(
              (entry) => entry.source_agent_id === agent.agent_id,
            );
            return {
              key: agent.agent_id,
              agentId: agent.agent_id,
              icon_url: listing?.icon_url ?? agent.icon_url,
              name: listing?.name ?? agent.name,
              description: listing?.description ?? agent.description ?? "",
              listing,
              primary_category: listing?.primary_category ?? "",
              category: listing?.category ?? "",
              published: listing?.published ?? false,
            };
          });
  const visible = rows
    .filter(matchesCategory)
    .filter((row) =>
      [row.name, row.description, row.primary_category, row.category].some(
        (value) => value.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    );
  const edit = async (row: Row) => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const contents = row.listing
        ? await publishedExpertsApi.editableFiles(row.listing.id)
        : [];
      setFiles(contents);
      setSelectedFile(contents[0]?.name ?? "");
      setEditing(row);
      setArchive(null);
      setPrompt("");
      setAvatarFile(null);
      setPrimary(row.primary_category);
      setCategory(row.category);
      setPublished(
        row.listing ? row.published : !!(row.agentId || row.templateId),
      );
      setName(row.listing?.name ?? row.name);
      setDescription(row.listing?.description ?? row.description);
      setSaveError("");
    } catch (err) {
      setError(apiErrorMessage(err, t("experts.loadFailed"), t));
    } finally {
      setSaving(false);
    }
  };
  const save = async () => {
    if (!editing || saving) return;
    if (creating && !archive) {
      setSaveError(t("sharedExperts.zipRequired"));
      return;
    }
    if (!primary.trim()) {
      setSaveError(t("sharedSkills.primaryRequired"));
      return;
    }
    if (!editing.templateId && !name.trim()) {
      setSaveError(t("sharedExperts.nameRequired"));
      return;
    }
    setSaving(true);
    setSaveError("");
    const body = {
      primary_category: primary.trim(),
      category: category.trim(),
      published,
    };
    try {
      let saved: ManagedExpert | undefined;
      if (creating) {
        saved = await publishedExpertsApi.create(
          { ...body, name: name.trim(), description, prompt },
          archive,
        );
        setQuery("");
        clearCategory();
        setTab("shared");
        setNotice(
          t("sharedExperts.created", {
            name: saved.name,
            count: saved.skill_count ?? 0,
          }),
        );
      } else if (editing.listing)
        saved = await publishedExpertsApi.updateListing(editing.listing.id, {
          ...body,
          name: name.trim(),
          description,
          file_contents: files,
        });
      else if (editing.templateId)
        saved = await publishedExpertsApi.publishBuiltin(
          editing.templateId,
          body,
        );
      else if (editing.agentId)
        saved = {
          ...body,
          ...(await publishedExpertsApi.publish(editing.agentId, {
            ...body,
            name: name.trim(),
            description,
          })),
        } as ManagedExpert;
      if (avatarFile && saved) {
        setEditing({ ...editing, listing: saved });
        await publishedExpertsApi.uploadAvatar(saved.id, avatarFile);
      }
      setEditing(null);
      reload();
    } catch (err) {
      setSaveError(apiErrorMessage(err, t("common.saveFailed"), t));
    } finally {
      setSaving(false);
    }
  };
  const mutate = async (row: ManagedExpert, refresh: boolean) => {
    if (saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      if (refresh) {
        await publishedExpertsApi.refresh(row.id);
        setNotice(t("sharedExperts.snapshotUpdated"));
      } else
        await publishedExpertsApi.updateListing(row.id, {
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
  const openManual = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const expert = await request<ExpertSummary>("/experts/default");
      setPrimary("");
      setCategory("");
      setPublished(false);
      setSource({ kind: "builtin", expert });
    } catch (err) {
      setError(apiErrorMessage(err, t("experts.createFailed"), t));
    } finally {
      setSaving(false);
    }
  };
  const listingFields = (
    <>
      <SharedCategoryFields
        categories={categories}
        primary={primary}
        secondary={category}
        onPrimary={setPrimary}
        onSecondary={setCategory}
        disabled={saving}
        secondaryLabel={t("sharedExperts.category")}
      />
      <Checkbox
        name="published"
        checked={published}
        onChange={(event) => setPublished(event.target.checked)}
        disabled={saving}
      >
        {t("sharedSkills.published")}
      </Checkbox>
    </>
  );
  return (
    <PageShell
      title={t("sharedExperts.title")}
      subtitle={t("sharedExperts.subtitle")}
      actions={
        canManage && (
          <Space>
            <Button onClick={reload} disabled={loading}>
              {t("common.refresh")}
            </Button>
            <Button
              disabled={loading || saving}
              onClick={() => {
                setTab("shared");
                void edit({
                  key: "new",
                  name: "",
                  description: "",
                  primary_category: "",
                  category: "",
                  published: false,
                });
              }}
            >
              {t("sharedExperts.importZip")}
            </Button>
            <Button
              type="primary"
              disabled={loading || saving}
              onClick={() => void openManual()}
            >
              {t("sharedExperts.create")}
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
            message={t("sharedExperts.lifecycleHint")}
            style={{ marginBottom: 16 }}
          />
          {error && <Alert type="error" role="alert" message={error} />}
          {notice && <Alert type="success" role="status" message={notice} />}
          {source && (
            <Suspense fallback={null}>
              <CreateFromExpertDrawer
                open
                source={source}
                lang={i18n.language?.startsWith("zh") ? "zh" : "en"}
                shared={{
                  fields: (
                    <>
                      <Alert
                        type="info"
                        showIcon
                        message={t("sharedExperts.manualHint")}
                        style={{ marginBottom: 16 }}
                      />
                      {listingFields}
                    </>
                  ),
                  primary_category: primary,
                  category,
                  published,
                }}
                onClose={() => setSource(null)}
                onCreated={() => {
                  setSource(null);
                  setQuery("");
                  clearCategory();
                  setTab("shared");
                  reload();
                }}
              />
            </Suspense>
          )}
          <Tabs
            activeKey={tab}
            onChange={(key) => {
              clearCategory();
              setTab(key);
            }}
            items={[
              { key: "shared", label: t("sharedExperts.catalog") },
              { key: "mine", label: t("sharedExperts.mine") },
              { key: "builtin", label: t("sharedExperts.builtin") },
              { key: "categories", label: t("sharedCategories.title") },
            ]}
          />
          {tab === "categories" ? (
            <SharedCategoryManager
              kind="experts"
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
                  aria-label={t("sharedExperts.search")}
                  placeholder={t("sharedExperts.search")}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  allowClear
                  style={{ maxWidth: 360 }}
                />
                {categoryFilter}
              </div>
              <Table<Row>
                rowKey="key"
                dataSource={visible}
                loading={loading}
                scroll={{ x: 950 }}
                pagination={{ pageSize: 15, showSizeChanger: false }}
                columns={[
                  {
                    title: t("sharedExperts.expert"),
                    dataIndex: "name",
                    render: (_, row) => (
                      <Space>
                        <ExpertIcon
                          iconUrl={row.listing?.icon_url ?? row.icon_url}
                          size={32}
                        />
                        <div>
                          <strong>{row.name}</strong>
                          <div>{row.description}</div>
                        </div>
                      </Space>
                    ),
                  },
                  {
                    title: t("sharedSkills.source"),
                    render: (_, row) =>
                      t(
                        row.templateId || row.listing?.builtin_template_id
                          ? "sharedExperts.fromBuiltin"
                          : row.agentId || row.listing?.source_agent_id
                          ? "sharedExperts.fromMine"
                          : "sharedExperts.standalone",
                      ),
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
                    title: t("sharedExperts.category"),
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
                    render: (_, row) => (
                      <Space wrap>
                        <Button disabled={saving} onClick={() => edit(row)}>
                          {t(
                            row.listing
                              ? "common.edit"
                              : "sharedExperts.publish",
                          )}
                        </Button>
                        {row.listing && (
                          <Button
                            disabled={saving}
                            onClick={() => void mutate(row.listing!, false)}
                          >
                            {t(
                              row.published
                                ? "sharedSkills.unpublish"
                                : "sharedSkills.publish",
                            )}
                          </Button>
                        )}
                        {row.listing?.source_agent_id &&
                          ownAgents.some(
                            (agent) =>
                              agent.agent_id === row.listing?.source_agent_id,
                          ) && (
                            <Button
                              disabled={saving}
                              onClick={() => void mutate(row.listing!, true)}
                            >
                              {t("sharedExperts.refreshSnapshot")}
                            </Button>
                          )}
                      </Space>
                    ),
                  },
                ]}
              />
              <Modal
                open={!!editing}
                destroyOnHidden
                title={creating ? t("sharedExperts.importZip") : editing?.name}
                footer={null}
                closable={!saving}
                maskClosable={!saving}
                onCancel={() => {
                  if (!saving) setEditing(null);
                }}
              >
                <Form
                  layout="vertical"
                  onFinish={() => void save()}
                  aria-label={t("sharedExperts.editListing")}
                >
                  {editing && (
                    <Form.Item
                      label={t("uploadControl.icon")}
                      help={t("uploadControl.saveHint")}
                    >
                      <ResourceAvatarPicker
                        key={editing.key}
                        imageUrl={editing.listing?.icon_url ?? editing.icon_url}
                        presets={[]}
                        disabled={saving}
                        onPick={(file) => setAvatarFile(file)}
                      />
                    </Form.Item>
                  )}
                  {creating && (
                    <Form.Item
                      label={t("sharedExperts.archive")}
                      required
                      htmlFor="expert-archive"
                      help={t("sharedExperts.archiveHint")}
                    >
                      <input
                        type="file"
                        accept=".zip,application/zip"
                        aria-required="true"
                        id="expert-archive"
                        disabled={saving}
                        onChange={(event) => {
                          const file = event.target.files?.[0] ?? null;
                          setArchive(file);
                          if (file && !name.trim())
                            setName(file.name.replace(/\.zip$/i, ""));
                        }}
                      />
                    </Form.Item>
                  )}
                  {(creating || editing?.agentId || editing?.listing) && (
                    <>
                      <Form.Item
                        label={t("sharedExperts.name")}
                        htmlFor="shared-expert-name"
                        required
                      >
                        <Input
                          id="shared-expert-name"
                          name="name"
                          value={name}
                          onChange={(event) => setName(event.target.value)}
                          required
                          disabled={saving}
                        />
                      </Form.Item>
                      <Form.Item
                        label={t("sharedExperts.description")}
                        htmlFor="shared-expert-description"
                      >
                        <Input.TextArea
                          id="shared-expert-description"
                          name="description"
                          value={description}
                          onChange={(event) =>
                            setDescription(event.target.value)
                          }
                          disabled={saving}
                        />
                      </Form.Item>
                    </>
                  )}
                  {creating && (
                    <Form.Item
                      label={t("sharedExperts.promptContent")}
                      htmlFor="expert-prompt"
                      help={t("sharedExperts.promptHint")}
                    >
                      <Input.TextArea
                        id="expert-prompt"
                        rows={5}
                        value={prompt}
                        disabled={saving}
                        onChange={(event) => setPrompt(event.target.value)}
                      />
                    </Form.Item>
                  )}
                  {files.length > 0 && (
                    <>
                      <Form.Item
                        label={t("sharedExperts.promptFile")}
                        htmlFor="shared-expert-file"
                      >
                        <select
                          id="shared-expert-file"
                          value={selectedFile}
                          disabled={saving}
                          onChange={(event) =>
                            setSelectedFile(event.target.value)
                          }
                        >
                          {files.map((file) => (
                            <option key={file.name} value={file.name}>
                              {file.name}
                            </option>
                          ))}
                        </select>
                      </Form.Item>
                      <Form.Item
                        label={t("sharedExperts.promptContent")}
                        htmlFor="shared-expert-content"
                        help={t("sharedExperts.updateHint")}
                      >
                        <Input.TextArea
                          id="shared-expert-content"
                          rows={12}
                          disabled={saving}
                          value={
                            files.find((file) => file.name === selectedFile)
                              ?.content ?? ""
                          }
                          onChange={(event) =>
                            setFiles((current) =>
                              current.map((file) =>
                                file.name === selectedFile
                                  ? { ...file, content: event.target.value }
                                  : file,
                              ),
                            )
                          }
                        />
                      </Form.Item>
                    </>
                  )}
                  {listingFields}
                  {saveError && (
                    <Alert
                      type="error"
                      role="alert"
                      message={saveError}
                      style={{ marginTop: 16 }}
                    />
                  )}
                  <div style={{ marginTop: 20 }}>
                    <Button type="primary" htmlType="submit" loading={saving}>
                      {t("common.save")}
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
