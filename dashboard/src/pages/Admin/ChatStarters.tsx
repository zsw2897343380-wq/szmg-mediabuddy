import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Tabs,
  Tag,
  Typography,
} from "antd";
import { ArrowDown, ArrowUp, ArrowUpRight, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import PageShell from "../../layouts/PageShell";
import {
  chatStartersApi,
  type StarterCapsule,
  type StarterConfig,
  type StarterMode,
  type StarterState,
  type StarterBindingOptions,
} from "../../api/modules/chatStarters";
import { apiErrorMessage } from "../../utils/apiError";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { userCan } from "../../utils/permissions";
import styles from "./ChatStarters.module.less";
import StarterIcon from "../../components/StarterIcon";
import CapsuleLists from "./CapsuleLists";
import { listsApi, type Audience } from "../../api/modules/capsuleLists";
import CapsuleIconUpload from "./CapsuleIconUpload";
import MenuSortList from "./MenuSortList";

const id = () => crypto.randomUUID();
const validH5Url = (value: string) => {
  try {
    const url = new URL(value);
    return (
      /^https?:\/\//i.test(value) &&
      ["http:", "https:"].includes(url.protocol) &&
      Boolean(url.hostname) &&
      !url.username &&
      !url.password &&
      !/[\s\\]/.test(value) &&
      !Array.from(value).some((char) => char.charCodeAt(0) < 32)
    );
  } catch {
    return false;
  }
};

export default function ChatStartersPage({
  embedded = false,
}: {
  embedded?: boolean;
}) {
  const { t } = useTranslation();
  const canManage = userCan(useCurrentUser(), "chat_starters_manage");
  const [state, setState] = useState<StarterState | null>(null);
  const [config, setConfig] = useState<StarterConfig | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [iconBusy, setIconBusy] = useState(false);
  const [resources, setResources] = useState<StarterBindingOptions>({
    users: [],
    experts: [],
    skills: [],
  });
  const [lists, setLists] = useState<Audience[]>([]);
  async function refreshLists() {
    try {
      setLists(await listsApi.all());
    } catch (e) {
      setError(apiErrorMessage(e, t("chatStarters.loadFailed"), t));
    }
  }
  const [resourceError, setResourceError] = useState("");
  const [resourceReload, setResourceReload] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [reload, setReload] = useState(0);
  const [modeFilter, setModeFilter] = useState("");
  const [previewMode, setPreviewMode] = useState("");
  const [copySource, setCopySource] = useState<string>();
  const [previewCapsule, setPreviewCapsule] = useState("");
  const [previewPrompt, setPreviewPrompt] = useState("");
  const [editing, setEditing] = useState<{
    kind: "mode" | "capsule";
    modeId: string;
    id: string;
    fresh: boolean;
  } | null>(null);
  const [form] = Form.useForm();
  const h5Url = Form.useWatch("h5_url", form) as string | undefined;
  const isLinkCapsule = Boolean(h5Url?.trim());
  useEffect(() => {
    if (!canManage) return;
    let active = true;
    chatStartersApi
      .resources()
      .then((data) => {
        if (active) {
          setResources(data);
          setResourceError("");
        }
      })
      .catch((e) => {
        if (active)
          setResourceError(apiErrorMessage(e, t("chatStarters.loadFailed"), t));
      });
    return () => {
      active = false;
    };
  }, [canManage, resourceReload, t]);
  useEffect(() => {
    if (!canManage) return;
    let active = true;
    setBusy(true);
    chatStartersApi
      .management()
      .then((data) => {
        if (active) {
          setState(data);
          setConfig(data.draft);
          setDirty(false);
          setError("");
        }
      })
      .catch((e) => {
        if (active)
          setError(apiErrorMessage(e, t("chatStarters.loadFailed"), t));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [reload, t, canManage]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const update = (next: StarterConfig) => {
    setConfig(next);
    setDirty(true);
    setStatus("");
  };
  const updateMode = (next: StarterMode) =>
    config &&
    update({
      ...config,
      modes: config.modes.map((m) => (m.id === next.id ? next : m)),
    });
  const save = async (publish: boolean) => {
    if (!config || !state) return;
    setBusy(true);
    setError("");
    try {
      const data = await chatStartersApi.save(config, state.revision, publish);
      setState(data);
      setConfig(data.draft);
      void refreshLists();
      setDirty(false);
      setStatus(t(publish ? "chatStarters.published" : "chatStarters.saved"));
    } catch (e) {
      setError(apiErrorMessage(e, t("chatStarters.saveFailed"), t));
    } finally {
      setBusy(false);
    }
  };
  const openMode = (mode?: StarterMode) => {
    const item = mode ?? {
      id: id(),
      name: "",
      name_en: "",
      icon: "💬",
      enabled: false,
      default_capsule_id: "",
      capsules: [],
    };
    form.resetFields();
    form.setFieldsValue(item);
    setEditing({ kind: "mode", modeId: item.id, id: item.id, fresh: !mode });
  };
  const openCapsule = (modeId: string, capsule?: StarterCapsule) => {
    void refreshLists();
    const item = capsule ?? {
      id: id(),
      name: "",
      name_en: "",
      icon: "✨",
      enabled: true,
      system_prompt: "",
      expert_id: "",
      skill_slugs: [],
      icon_svg: "",
      h5_url: "",
      templates: [
        { id: id(), title: "", title_en: "", prompt: "", prompt_en: "" },
      ],
    };
    form.resetFields();
    setCopySource(undefined);
    form.setFieldsValue({ ...item, modeId });
    setEditing({ kind: "capsule", modeId, id: item.id, fresh: !capsule });
  };
  const applyEdit = async () => {
    if (!editing || !config) return;
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    if (editing.kind === "mode") {
      const old = config.modes.find((m) => m.id === editing.id);
      const mode: StarterMode = {
        ...values,
        id: editing.id,
        capsules: old?.capsules ?? [],
        default_capsule_id: values.default_capsule_id || "",
      };
      update({
        ...config,
        modes: editing.fresh
          ? [...config.modes, mode]
          : config.modes.map((m) => (m.id === mode.id ? mode : m)),
      });
    } else {
      const { modeId, ...fields } = values;
      const previous = config.modes
        .flatMap((m) => m.capsules)
        .find((c) => c.id === editing.id);
      const capsule: StarterCapsule = {
        ...fields,
        h5_group_visible: fields.h5_group_visible ?? false,
        h5_list_ids: fields.h5_list_ids ?? [],
        h5_allowlist: [
          ...new Set<string>(
            (fields.h5_allowlist ?? [])
              .map((s: string) => s.trim())
              .filter(Boolean),
          ),
        ],
        id: editing.id,
        expert_id: isLinkCapsule
          ? previous?.expert_id ?? ""
          : fields.expert_id || "",
        skill_slugs: isLinkCapsule
          ? previous?.skill_slugs ?? []
          : fields.skill_slugs || [],
        icon_svg: fields.icon_svg || "",
        h5_url: fields.h5_url?.trim() || "",
        system_prompt: isLinkCapsule
          ? previous?.system_prompt ?? ""
          : fields.system_prompt || "",
        templates: fields.h5_url?.trim()
          ? previous?.templates ?? []
          : fields.templates || [],
      };
      update({
        ...config,
        modes: config.modes.map((m) => {
          const existing = m.capsules.some((c) => c.id === editing.id);
          let capsules = m.capsules.filter((c) => c.id !== editing.id);
          if (m.id === modeId)
            capsules = existing
              ? m.capsules.map((c) => (c.id === editing.id ? capsule : c))
              : [...capsules, capsule];
          const defaultId = capsules.some(
            (c) => c.enabled && !c.h5_url && c.id === m.default_capsule_id,
          )
            ? m.default_capsule_id
            : capsules.find((c) => c.enabled && !c.h5_url)?.id ?? "";
          return {
            ...m,
            capsules,
            default_capsule_id: defaultId,
            enabled:
              capsules.some((c) => c.enabled) &&
              (m.enabled || (editing.fresh && m.id === modeId)),
          };
        }),
      });
    }
    setEditing(null);
  };
  const order = (
    index: number,
    count: number,
    apply: (delta: number) => void,
  ) => (
    <Space size={0}>
      <Button
        type="text"
        aria-label={t("chatStarters.up")}
        disabled={index === 0}
        icon={<ArrowUp size={16} />}
        onClick={() => apply(-1)}
      />
      <Button
        type="text"
        aria-label={t("chatStarters.down")}
        disabled={index === count - 1}
        icon={<ArrowDown size={16} />}
        onClick={() => apply(1)}
      />
    </Space>
  );
  if (!canManage)
    return <Alert type="error" message={t("common.noPermission")} />;
  const activeModes = config?.modes.filter((m) => m.enabled) ?? [];
  const shownMode =
    activeModes.find((m) => m.id === previewMode) ?? activeModes[0];
  const shownCapsules = shownMode?.capsules.filter((c) => c.enabled) ?? [];
  const shownChatCapsules = shownCapsules.filter((c) => !c.h5_url);
  const shownCapsule =
    shownChatCapsules.find((c) => c.id === previewCapsule) ??
    shownChatCapsules.find((c) => c.id === shownMode?.default_capsule_id) ??
    shownChatCapsules[0];
  const sources =
    editing?.kind === "capsule"
      ? config?.modes.flatMap((mode) =>
          mode.capsules.flatMap((c) => {
            const names = c.h5_allowlist ?? [];
            const listIds = c.h5_list_ids ?? [];
            if (c.id === editing.id || (!names.length && !listIds.length))
              return [];
            return [
              {
                value: c.id,
                label:
                  mode.name +
                  " / " +
                  c.name +
                  " (" +
                  (names.length + listIds.length) +
                  ")",
                names,
                listIds,
              },
            ];
          }),
        ) ?? []
      : [];
  const source = sources.find((s) => s.value === copySource);
  function copyAllowlist(merge: boolean) {
    if (!source) return;
    const ids: string[] = form.getFieldValue("h5_list_ids") ?? [];
    form.setFieldValue(
      "h5_list_ids",
      merge ? [...new Set([...ids, ...source.listIds])] : [...source.listIds],
    );
    const existing: string[] = form.getFieldValue("h5_allowlist") ?? [];
    form.setFieldValue(
      "h5_allowlist",
      merge ? [...new Set([...existing, ...source.names])] : [...source.names],
    );
    setCopySource(undefined);
  }
  const editingMode = config?.modes.find((m) => m.id === editing?.modeId);
  return (
    <PageShell title={t("chatStarters.title")} embedded={embedded}>
      <div className={styles.page}>
        <Alert type="info" showIcon message={t("chatStarters.description")} />
        {error && (
          <Alert
            type="error"
            showIcon
            message={error}
            action={
              <Button onClick={() => setReload((v) => v + 1)}>
                {t("common.retry")}
              </Button>
            }
          />
        )}
        {status && (
          <div role="status">
            <Alert type="success" showIcon message={status} />
          </div>
        )}
        <Space wrap>
          <Tag color={dirty ? "orange" : "blue"}>
            {t(dirty ? "chatStarters.unsaved" : "chatStarters.draft")}
          </Tag>
          <Button
            loading={busy}
            disabled={!config}
            onClick={() => void save(false)}
          >
            {t("chatStarters.saveDraft")}
          </Button>
          <Button
            type="primary"
            loading={busy}
            disabled={!config}
            onClick={() => void save(true)}
          >
            {t("chatStarters.publish")}
          </Button>
          <Popconfirm
            title={t("chatStarters.resetConfirm")}
            onConfirm={async () => {
              try {
                update(await chatStartersApi.defaults());
              } catch (e) {
                setError(apiErrorMessage(e, t("chatStarters.loadFailed"), t));
              }
            }}
          >
            <Button>{t("chatStarters.reset")}</Button>
          </Popconfirm>
        </Space>
        {config && (
          <Tabs
            onChange={(key) => {
              if (key === "lists") void refreshLists();
            }}
            items={[
              {
                key: "capsules",
                label: t("chatStarters.capsules"),
                children: (
                  <>
                    <Space wrap className={styles.toolbar}>
                      <Select
                        aria-label={t("chatStarters.mode")}
                        value={modeFilter}
                        onChange={setModeFilter}
                        options={[
                          { value: "", label: t("chatStarters.allModes") },
                          ...config.modes.map((m) => ({
                            value: m.id,
                            label: m.name,
                          })),
                        ]}
                        style={{ minWidth: 180 }}
                      />
                      <Button
                        icon={<Plus size={16} />}
                        onClick={() =>
                          openCapsule(modeFilter || config.modes[0].id)
                        }
                      >
                        {t("chatStarters.addCapsule")}
                      </Button>
                    </Space>
                    <Typography.Paragraph type="secondary">
                      {t("chatStarters.capsuleDragHint")}
                    </Typography.Paragraph>
                    <div className={styles.sortScroll}>
                      <div className={styles.sortTable}>
                        <div className={styles.sortHeader}>
                          <span className={styles.handleSpace} />
                          <span className={styles.sortName}>
                            {t("chatStarters.name")}
                          </span>
                          <span className={styles.sortMode}>
                            {t("chatStarters.mode")}
                          </span>
                          <span className={styles.sortCount}>
                            {t("chatStarters.templates")}
                          </span>
                          <span className={styles.sortActions}>
                            {t("common.actions")}
                          </span>
                        </div>
                        {config.modes
                          .filter((m) => !modeFilter || m.id === modeFilter)
                          .map((mode) => (
                            <MenuSortList
                              key={mode.id}
                              ids={mode.capsules.map((c) => c.id)}
                              label={(key) =>
                                mode.capsules.find((c) => c.id === key)!.name
                              }
                              disabled={busy}
                              dragHint={t("chatStarters.capsuleDragHint")}
                              onReorder={(ids) =>
                                updateMode({
                                  ...mode,
                                  capsules: ids.map(
                                    (key) =>
                                      mode.capsules.find((c) => c.id === key)!,
                                  ),
                                })
                              }
                              render={(key) => {
                                const capsule = mode.capsules.find(
                                  (c) => c.id === key,
                                )!;
                                return (
                                  <>
                                    <span className={styles.sortName}>
                                      <StarterIcon {...capsule} />{" "}
                                      {capsule.name}{" "}
                                      <Tag>
                                        {capsule.h5_group_visible
                                          ? t(
                                              capsule.h5_allowlist?.length ||
                                                capsule.h5_list_ids?.length
                                                ? "chatStarters.groupPlus"
                                                : "chatStarters.groupOnly",
                                            )
                                          : capsule.h5_allowlist?.length ||
                                            capsule.h5_list_ids?.length
                                          ? t("chatStarters.h5Count", {
                                              n:
                                                capsule.h5_allowlist?.length ??
                                                0,
                                              lists:
                                                capsule.h5_list_ids?.length ??
                                                0,
                                            })
                                          : t("chatStarters.h5Hidden")}
                                      </Tag>
                                      {!capsule.enabled && (
                                        <Tag>{t("chatStarters.disabled")}</Tag>
                                      )}
                                    </span>
                                    <span className={styles.sortMode}>
                                      {mode.name}
                                    </span>
                                    <span className={styles.sortCount}>
                                      {capsule.h5_url
                                        ? t("chatStarters.linkCapsule")
                                        : capsule.templates.length}
                                    </span>
                                    <Space className={styles.sortActions}>
                                      <Button
                                        onClick={() =>
                                          openCapsule(mode.id, capsule)
                                        }
                                      >
                                        {t("common.edit")}
                                      </Button>
                                      <Popconfirm
                                        title={t("chatStarters.deleteConfirm")}
                                        onConfirm={() => {
                                          const capsules = mode.capsules.filter(
                                            (c) => c.id !== capsule.id,
                                          );
                                          updateMode({
                                            ...mode,
                                            capsules,
                                            enabled:
                                              mode.enabled &&
                                              capsules.some((c) => c.enabled),
                                            default_capsule_id:
                                              mode.default_capsule_id ===
                                              capsule.id
                                                ? capsules.find(
                                                    (c) =>
                                                      c.enabled && !c.h5_url,
                                                  )?.id ?? ""
                                                : mode.default_capsule_id,
                                          });
                                        }}
                                      >
                                        <Button danger>
                                          {t("common.delete")}
                                        </Button>
                                      </Popconfirm>
                                    </Space>
                                  </>
                                );
                              }}
                            />
                          ))}
                        {!config.modes.some(
                          (m) =>
                            (!modeFilter || m.id === modeFilter) &&
                            m.capsules.length > 0,
                        ) && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />}
                      </div>
                    </div>
                  </>
                ),
              },
              {
                key: "modes",
                label: t("chatStarters.modes"),
                children: (
                  <>
                    <Button
                      className={styles.toolbar}
                      icon={<Plus size={16} />}
                      onClick={() => openMode()}
                    >
                      {t("chatStarters.addMode")}
                    </Button>
                    <Typography.Paragraph type="secondary">
                      {t("chatStarters.modeDragHint")}
                    </Typography.Paragraph>
                    <div className={styles.sortScroll}>
                      <div className={styles.sortTable}>
                        <div className={styles.sortHeader}>
                          <span className={styles.handleSpace} />
                          <span className={styles.sortName}>
                            {t("chatStarters.name")}
                          </span>
                          <span className={styles.sortCount}>
                            {t("chatStarters.capsules")}
                          </span>
                          <span className={styles.sortActions}>
                            {t("common.actions")}
                          </span>
                        </div>
                        <MenuSortList
                          ids={config.modes.map((m) => m.id)}
                          label={(key) =>
                            config.modes.find((m) => m.id === key)!.name
                          }
                          disabled={busy}
                          dragHint={t("chatStarters.modeDragHint")}
                          onReorder={(ids) =>
                            update({
                              ...config,
                              modes: ids.map(
                                (key) =>
                                  config.modes.find((m) => m.id === key)!,
                              ),
                            })
                          }
                          render={(key) => {
                            const mode = config.modes.find(
                              (m) => m.id === key,
                            )!;
                            return (
                              <>
                                <span className={styles.sortName}>
                                  {mode.icon} {mode.name}{" "}
                                  {!mode.enabled && (
                                    <Tag>{t("chatStarters.disabled")}</Tag>
                                  )}
                                </span>
                                <span className={styles.sortCount}>
                                  {mode.capsules.length}
                                </span>
                                <Space className={styles.sortActions}>
                                  <Button onClick={() => openMode(mode)}>
                                    {t("common.edit")}
                                  </Button>
                                  <Popconfirm
                                    title={t("chatStarters.deleteModeConfirm")}
                                    onConfirm={() =>
                                      update({
                                        ...config,
                                        modes: config.modes.filter(
                                          (m) => m.id !== mode.id,
                                        ),
                                      })
                                    }
                                  >
                                    <Button
                                      danger
                                      disabled={config.modes.length === 1}
                                    >
                                      {t("common.delete")}
                                    </Button>
                                  </Popconfirm>
                                </Space>
                              </>
                            );
                          }}
                        />
                      </div>
                    </div>
                  </>
                ),
              },
              {
                key: "welcome",
                label: t("chatStarters.welcome"),
                children: (
                  <Form layout="vertical" className={styles.welcomeForm}>
                    {(
                      ["title", "title_en", "subtitle", "subtitle_en"] as const
                    ).map((key) => (
                      <Form.Item
                        key={key}
                        htmlFor={`starter-${key}`}
                        label={t(
                          `chatStarters.${
                            key === "title" ? "headingLabel" : key
                          }`,
                        )}
                      >
                        <Input
                          id={`starter-${key}`}
                          value={config[key]}
                          maxLength={key.startsWith("title") ? 80 : 300}
                          onChange={(e) =>
                            update({ ...config, [key]: e.target.value })
                          }
                        />
                      </Form.Item>
                    ))}
                  </Form>
                ),
              },
              {
                key: "lists",
                label: t("audience.title"),
                children: <CapsuleLists lists={lists} refresh={refreshLists} />,
              },
              {
                key: "preview",
                label: t("chatStarters.preview"),
                children: (
                  <Card className={styles.preview}>
                    <Typography.Title level={2}>
                      {config.title}
                    </Typography.Title>
                    <p>{config.subtitle}</p>
                    <Space wrap>
                      {activeModes.map((m) => (
                        <Button
                          key={m.id}
                          type={m.id === shownMode?.id ? "primary" : "default"}
                          onClick={() => {
                            setPreviewMode(m.id);
                            setPreviewCapsule("");
                            setPreviewPrompt("");
                          }}
                        >
                          {m.icon} {m.name}
                        </Button>
                      ))}
                    </Space>
                    <Space wrap className={styles.toolbar}>
                      {shownCapsules.map((c) => (
                        <Button
                          key={c.id}
                          shape="round"
                          href={c.h5_url || undefined}
                          target={c.h5_url ? "_blank" : undefined}
                          rel={c.h5_url ? "noopener noreferrer" : undefined}
                          title={
                            c.h5_url
                              ? t("chatStarters.openPageNewTab")
                              : undefined
                          }
                          type={
                            c.id === shownCapsule?.id ? "primary" : "default"
                          }
                          onClick={
                            c.h5_url ? undefined : () => setPreviewCapsule(c.id)
                          }
                        >
                          <StarterIcon {...c} /> {c.name}
                          {c.h5_url && (
                            <ArrowUpRight size={14} aria-hidden="true" />
                          )}
                        </Button>
                      ))}
                    </Space>
                    <div className={styles.templates}>
                      {shownCapsule?.templates.map((item) => (
                        <Button
                          key={item.id}
                          onClick={() => setPreviewPrompt(item.prompt)}
                        >
                          {item.title}
                        </Button>
                      ))}
                    </div>
                    <Input.TextArea
                      aria-label={t("chatStarters.promptPreview")}
                      value={previewPrompt}
                      readOnly
                      autoSize={{ minRows: 4, maxRows: 12 }}
                    />
                  </Card>
                ),
              },
            ]}
          />
        )}
      </div>
      <Modal
        open={!!editing}
        title={t(
          editing?.kind === "mode"
            ? "chatStarters.editMode"
            : "chatStarters.editCapsule",
        )}
        onCancel={() => {
          if (!iconBusy) setEditing(null);
        }}
        onOk={() => void applyEdit()}
        width={760}
        okText={t("common.save")}
        cancelText={t("common.cancel")}
        destroyOnClose
        okButtonProps={{ disabled: iconBusy }}
        cancelButtonProps={{ disabled: iconBusy }}
      >
        <Form form={form} layout="vertical" preserve scrollToFirstError>
          {editing?.kind === "capsule" && (
            <Form.Item
              name="modeId"
              label={t("chatStarters.mode")}
              rules={[{ required: true }]}
            >
              <Select
                options={config?.modes.map((m) => ({
                  value: m.id,
                  label: m.name,
                }))}
              />
            </Form.Item>
          )}
          <Form.Item
            name="name"
            label={t("chatStarters.name")}
            rules={[{ required: true, whitespace: true }]}
          >
            <Input maxLength={80} />
          </Form.Item>
          <Form.Item name="name_en" label={t("chatStarters.englishName")}>
            <Input maxLength={160} />
          </Form.Item>
          <Form.Item
            name="icon"
            label={t("chatStarters.icon")}
            extra={t("chatStarters.iconHelp")}
          >
            <Input maxLength={16} />
          </Form.Item>
          <Form.Item
            name="enabled"
            label={t("chatStarters.enabled")}
            valuePropName="checked"
          >
            <Switch
              disabled={
                editing?.kind === "mode" &&
                !editingMode?.capsules.some((c) => c.enabled)
              }
            />
          </Form.Item>
          {editing?.kind === "mode" ? (
            <>
              <Alert message={t("chatStarters.modeHelp")} type="info" />
              <Form.Item
                name="default_capsule_id"
                label={t("chatStarters.defaultCapsule")}
              >
                <Select
                  allowClear
                  options={editingMode?.capsules
                    .filter((c) => c.enabled && !c.h5_url)
                    .map((c) => ({ value: c.id, label: c.name }))}
                />
              </Form.Item>
            </>
          ) : (
            <>
              <Form.Item
                name="icon_svg"
                label={t("chatStarters.svgIcon")}
                extra={t("chatStarters.svgHelp")}
              >
                <CapsuleIconUpload onBusyChange={setIconBusy} />
              </Form.Item>
              {resourceError && (
                <Alert
                  type="error"
                  message={resourceError}
                  action={
                    <Button onClick={() => setResourceReload((v) => v + 1)}>
                      {t("common.retry")}
                    </Button>
                  }
                />
              )}
              <Form.Item
                name="h5_group_visible"
                label={t("chatStarters.groupVisible")}
                extra={t("chatStarters.groupHelp")}
                valuePropName="checked"
              >
                <Switch aria-label={t("chatStarters.groupVisible")} />
              </Form.Item>
              <Form.Item name="h5_list_ids" label={t("audience.link")}>
                <Select
                  mode="multiple"
                  allowClear
                  optionFilterProp="label"
                  options={lists.map((l) => ({
                    value: l.whitelist_id,
                    label:
                      l.name +
                      " (" +
                      l.total +
                      ")" +
                      (l.enabled ? "" : t("audience.pausedLabel")),
                  }))}
                />
              </Form.Item>
              <Form.Item
                name="h5_allowlist"
                label={t("chatStarters.h5Allowlist")}
                extra={
                  <>
                    {t("chatStarters.h5AllowlistHelp")}
                    <div className={styles.copyAllowlist}>
                      <Select
                        aria-label={t("chatStarters.copyFrom")}
                        placeholder={t(
                          sources.length
                            ? "chatStarters.copyFrom"
                            : "chatStarters.noSource",
                        )}
                        showSearch
                        allowClear
                        optionFilterProp="label"
                        disabled={!sources.length}
                        value={copySource}
                        onChange={setCopySource}
                        options={sources}
                      />
                      <Button
                        disabled={!source}
                        onClick={() => copyAllowlist(true)}
                      >
                        {t("chatStarters.mergeList")}
                      </Button>
                      <Popconfirm
                        disabled={!source}
                        title={t("chatStarters.replaceConfirm", {
                          name: source?.label,
                        })}
                        okText={t("chatStarters.replaceList")}
                        cancelText={t("common.cancel")}
                        onConfirm={() => copyAllowlist(false)}
                      >
                        <Button disabled={!source}>
                          {t("chatStarters.replaceList")}
                        </Button>
                      </Popconfirm>
                    </div>
                  </>
                }
              >
                <Select
                  mode="tags"
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  tokenSeparators={[",", "，", "\n"]}
                  maxTagCount="responsive"
                  placeholder={t("chatStarters.h5Pick")}
                  options={resources.users.map((u) => ({
                    value: u.username,
                    label: u.display_name
                      ? u.display_name + " (@" + u.username + ")"
                      : u.username,
                  }))}
                />
              </Form.Item>
              <Form.Item
                name="h5_url"
                label={t("chatStarters.h5Url")}
                extra={t("chatStarters.h5UrlHelp")}
                rules={[
                  {
                    validator: async (_, value: string | undefined) => {
                      const url = value?.trim();
                      if (!url) return;
                      if (!validH5Url(url))
                        throw new Error(t("chatStarters.invalidH5Url"));
                    },
                  },
                ]}
              >
                <Input maxLength={2048} placeholder="https://" />
              </Form.Item>
              {isLinkCapsule && (
                <Alert
                  type="info"
                  message={t("chatStarters.linkCapsule")}
                  action={
                    <Button
                      href={
                        validH5Url(h5Url?.trim() || "")
                          ? h5Url?.trim()
                          : undefined
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      disabled={!validH5Url(h5Url?.trim() || "")}
                    >
                      {t("chatStarters.testOpen")}
                    </Button>
                  }
                />
              )}
              {!isLinkCapsule && (
                <>
                  <Form.Item
                    name="expert_id"
                    label={t("chatStarters.boundExpert")}
                  >
                    <Select
                      allowClear
                      showSearch
                      optionFilterProp="label"
                      options={resources.experts.map((r) => ({
                        value: r.id,
                        label: `${r.name} · ${r.category}`,
                      }))}
                    />
                  </Form.Item>
                  <Form.Item
                    name="skill_slugs"
                    label={t("chatStarters.boundSkills")}
                    extra={t("chatStarters.bindingHelp")}
                  >
                    <Select
                      mode="multiple"
                      allowClear
                      showSearch
                      optionFilterProp="label"
                      options={resources.skills.map((r) => ({
                        value: r.id,
                        label: `${r.name} · ${r.category}`,
                      }))}
                    />
                  </Form.Item>
                  <Form.Item
                    name="system_prompt"
                    label={t("chatStarters.systemPrompt")}
                    extra={t("chatStarters.systemPromptHelp")}
                  >
                    <Input.TextArea
                      autoSize={{ minRows: 4, maxRows: 12 }}
                      maxLength={20000}
                      showCount
                    />
                  </Form.Item>
                  <Form.List
                    name="templates"
                    rules={[
                      {
                        validator: async (_, items) => {
                          if (!items?.length)
                            throw new Error(t("chatStarters.templateRequired"));
                        },
                      },
                    ]}
                  >
                    {(fields, { add, remove, move: moveField }, { errors }) => (
                      <>
                        {fields.map((field, index) => (
                          <Card
                            key={field.key}
                            size="small"
                            className={styles.templateCard}
                            title={`${t("chatStarters.template")} ${index + 1}`}
                            extra={
                              <Space>
                                {order(index, fields.length, (d) =>
                                  moveField(index, index + d),
                                )}
                                <Button
                                  danger
                                  disabled={fields.length === 1}
                                  onClick={() => remove(index)}
                                >
                                  {t("common.delete")}
                                </Button>
                              </Space>
                            }
                          >
                            <Form.Item name={[field.name, "id"]} hidden>
                              <Input />
                            </Form.Item>
                            <Form.Item
                              name={[field.name, "title"]}
                              label={t("chatStarters.templateTitle")}
                              rules={[{ required: true, whitespace: true }]}
                            >
                              <Input maxLength={80} />
                            </Form.Item>
                            <Form.Item
                              name={[field.name, "title_en"]}
                              label={t("chatStarters.englishTitle")}
                            >
                              <Input maxLength={160} />
                            </Form.Item>
                            <Form.Item
                              name={[field.name, "prompt"]}
                              label={t("chatStarters.prompt")}
                              rules={[{ required: true, whitespace: true }]}
                            >
                              <Input.TextArea
                                autoSize={{ minRows: 3, maxRows: 10 }}
                                maxLength={20000}
                                showCount
                              />
                            </Form.Item>
                            <Form.Item
                              name={[field.name, "prompt_en"]}
                              label={t("chatStarters.englishPrompt")}
                            >
                              <Input.TextArea
                                autoSize={{ minRows: 2, maxRows: 8 }}
                                maxLength={20000}
                              />
                            </Form.Item>
                          </Card>
                        ))}
                        <Form.ErrorList errors={errors} />
                        <Button
                          icon={<Plus size={16} />}
                          onClick={() =>
                            add({
                              id: id(),
                              title: "",
                              title_en: "",
                              prompt: "",
                              prompt_en: "",
                            })
                          }
                        >
                          {t("chatStarters.addTemplate")}
                        </Button>
                      </>
                    )}
                  </Form.List>
                </>
              )}
            </>
          )}
        </Form>
      </Modal>
    </PageShell>
  );
}
