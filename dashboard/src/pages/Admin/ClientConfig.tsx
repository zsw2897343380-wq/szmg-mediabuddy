import { lazy, Suspense, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Alert,
  Button,
  Card,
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
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, Folder } from "lucide-react";
import { usePluginApps } from "../../hooks/usePluginApps";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { userCan } from "../../utils/permissions";
import {
  clientMenusApi,
  CLIENT_MENUS_CHANGED,
  type MenuConfig,
  type MenuState,
  type MenuSurface,
  type ClientMenuItem,
  type MenuGroup,
} from "../../api/modules/clientMenus";
import {
  applyClientMenus,
  clientMenuCatalog,
  clientMenuRootOrder,
  clientNavigationSections,
  menuIcon,
  menuIcons,
  withPluginMenus,
} from "../../layouts/clientMenus";
import { navSectionLabel } from "../../layouts/sidebarNav";
import { apiErrorMessage } from "../../utils/apiError";
import { safeWebMenuUrl } from "../../utils/webMenuUrl";
import PageShell from "../../layouts/PageShell";
import PageLoading from "../../components/PageLoading";
import MenuSortList from "./MenuSortList";
import styles from "./ClientConfig.module.less";

const ChatStarters = lazy(() => import("./ChatStarters"));
const PublishedClientPreview = lazy(() => import("./PublishedClientPreview"));

export default function ClientConfigPage() {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const [params, setParams] = useSearchParams();
  const menus = userCan(user, "client_menus_manage");
  const starters = userCan(user, "chat_starters_manage");
  const tab =
    params.get("tab") === "starter" && starters
      ? "starter"
      : menus
      ? "menus"
      : "starter";
  return (
    <PageShell title={t("clientMenus.title")}>
      <Tabs
        activeKey={tab}
        onChange={(key) => setParams({ tab: key })}
        items={[
          ...(menus
            ? [
                {
                  key: "menus",
                  label: t("clientMenus.menus"),
                  children: <MenuEditor />,
                },
              ]
            : []),
          ...(starters
            ? [
                {
                  key: "starter",
                  label: t("chatStarters.title"),
                  children: (
                    <Suspense fallback={<PageLoading />}>
                      <ChatStarters embedded />
                    </Suspense>
                  ),
                },
              ]
            : []),
        ]}
      />
    </PageShell>
  );
}

function MenuEditor() {
  const { t, i18n } = useTranslation();
  const user = useCurrentUser();
  const [state, setState] = useState<MenuState | null>(null);
  const [draft, setConfig] = useState<MenuConfig | null>(null);
  const [surfaceKey, setSurfaceKey] = useState<"pc" | "h5">("pc");
  const [publishedPreview, setPublishedPreview] = useState(false);
  const [previewLanguage, setPreviewLanguage] = useState(
    i18n.language.startsWith("zh") ? "zh" : "en",
  );
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    new Set(),
  );
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<{
    kind: "item" | "group";
    id: string;
    fresh?: boolean;
  } | null>(null);
  const [form] = Form.useForm();
  // Editing the organization catalog must not depend on the editor's own feature permissions.
  const pluginApps = usePluginApps(user?.id);
  const catalogFor = (locale: string) =>
    clientMenuCatalog(user ? { ...user, role: "admin" } : null, true, {
      pluginApps,
      locale,
    });
  const catalog = catalogFor(i18n.language);
  const names = {
    name: t("nav.apps", { lng: "zh" }),
    name_en: t("nav.apps", { lng: "en" }),
  };
  const config = draft && {
    pc: withPluginMenus(draft.pc, catalog, names),
    h5: withPluginMenus(draft.h5, catalog, names),
  };
  const byKey = new Map(
    catalog.flatMap((s) => s.items.map((item) => [item.key, item] as const)),
  );
  const surface = config?.[surfaceKey];
  const editingWeb =
    editing?.kind === "item" &&
    (editing.fresh ||
      surface?.items.find((item) => item.key === editing.id)?.type === "web");
  const label = (item: ClientMenuItem, language = i18n.language) =>
    (language.startsWith("zh") ? item.name : item.name_en) ||
    byKey.get(item.key)?.label ||
    t(
      item.key === "experts"
        ? "nav.experts"
        : byKey.get(item.key)?.labelKey || item.key,
      { lng: language },
    );

  useEffect(() => {
    let active = true;
    setBusy(true);
    clientMenusApi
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
        if (active) setError(apiErrorMessage(e, t("clientMenus.failed"), t));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [reload, t]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const update = (next: MenuSurface) => {
    if (!config) return;
    setConfig({
      ...config,
      [surfaceKey]: { ...next, root_order: clientMenuRootOrder(next) },
    });
    setDirty(true);
    setStatus("");
  };
  const save = async (publish: boolean) => {
    if (!config || !state) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const next = await clientMenusApi.save(config, state.revision, publish);
      setState(next);
      setConfig(next.draft);
      setDirty(false);
      setStatus(t(publish ? "clientMenus.published" : "clientMenus.saved"));
      if (publish) window.dispatchEvent(new Event(CLIENT_MENUS_CHANGED));
    } catch (e) {
      setError(apiErrorMessage(e, t("clientMenus.failed"), t));
    } finally {
      setBusy(false);
    }
  };
  const editItem = (item: ClientMenuItem) => {
    form.resetFields();
    form.setFieldsValue(item);
    setEditing({ kind: "item", id: item.key });
  };
  const addWebMenu = () => {
    form.resetFields();
    form.setFieldsValue({
      name: "",
      name_en: "",
      icon: "globe",
      group: "",
      url: "",
      open_mode: "embed",
    });
    setEditing({
      kind: "item",
      id: `web_${crypto.randomUUID().replaceAll("-", "")}`,
      fresh: true,
    });
  };
  const editGroup = (group?: MenuGroup) => {
    form.resetFields();
    form.setFieldsValue(group || { name: "", name_en: "", enabled: true });
    setEditing({
      kind: "group",
      id: group?.id || `c_${crypto.randomUUID().replaceAll("-", "")}`,
      fresh: !group,
    });
  };
  const submitEdit = async () => {
    const values = await form.validateFields();
    if (!surface || !editing) return;
    if (editing.kind === "item") {
      const item = {
        name: values.name?.trim() || "",
        name_en: values.name_en?.trim() || "",
        icon: values.icon,
        group: values.group || null,
        ...(editingWeb
          ? {
              type: "web" as const,
              url: safeWebMenuUrl(values.url)!,
              open_mode: values.open_mode,
            }
          : {}),
      };
      update({
        ...surface,
        items: editing.fresh
          ? [...surface.items, { ...item, key: editing.id, enabled: true }]
          : surface.items.map((current) =>
              current.key === editing.id ? { ...current, ...item } : current,
            ),
      });
    } else {
      const group: MenuGroup = {
        id: editing.id,
        name: values.name.trim(),
        name_en: values.name_en.trim(),
        enabled: values.enabled ?? true,
      };
      update({
        ...surface,
        groups: editing.fresh
          ? [...surface.groups, group]
          : surface.groups.map((g) => (g.id === group.id ? group : g)),
      });
    }
    setEditing(null);
  };
  const reorderItems = (keys: string[]) => {
    if (!surface) return;
    const set = new Set(keys);
    const ordered = keys.map(
      (key) => surface.items.find((item) => item.key === key)!,
    );
    let index = 0;
    update({
      ...surface,
      items: surface.items.map((item) =>
        set.has(item.key) ? ordered[index++] : item,
      ),
    });
  };
  const renderItem = (item: ClientMenuItem) => (
    <>
      <span className={styles.icon}>
        {menuIcon(item.icon) ?? byKey.get(item.key)?.icon}
      </span>
      <span className={styles.itemName}>{label(item)}</span>
      {item.type === "web" && <Tag>{t("clientMenus.webMenu")}</Tag>}
      <Switch
        aria-label={t("clientMenus.enableItem", { name: label(item) })}
        checked={item.enabled}
        disabled={busy || item.key === "chat"}
        onChange={(enabled) =>
          update({
            ...surface!,
            items: surface!.items.map((i) =>
              i.key === item.key ? { ...i, enabled } : i,
            ),
          })
        }
      />
      <Button
        disabled={busy}
        onClick={() => editItem(item)}
        aria-label={t("clientMenus.editItem", { name: label(item) })}
      >
        {t("common.edit")}
      </Button>
      {item.type === "web" && (
        <Popconfirm
          title={t("clientMenus.deleteWebConfirm")}
          onConfirm={() =>
            update({
              ...surface!,
              items: surface!.items.filter((entry) => entry.key !== item.key),
            })
          }
        >
          <Button
            danger
            disabled={busy}
            aria-label={t("clientMenus.deleteItem", { name: label(item) })}
          >
            {t("common.delete")}
          </Button>
        </Popconfirm>
      )}
    </>
  );
  const renderItems = (group: string | null) => {
    const items = surface!.items.filter((item) => item.group === group);
    return (
      <>
        <MenuSortList
          ids={items.filter((i) => i.enabled).map((i) => i.key)}
          label={(key) => label(items.find((i) => i.key === key)!)}
          disabled={busy}
          onReorder={reorderItems}
          render={(key) => renderItem(items.find((i) => i.key === key)!)}
        />
        {items
          .filter((i) => !i.enabled)
          .map((item) => (
            <div className={`${styles.row} ${styles.disabled}`} key={item.key}>
              <span className={styles.handleSpace} />
              {renderItem(item)}
            </div>
          ))}
      </>
    );
  };
  const preview = surface
    ? clientNavigationSections(
        applyClientMenus(catalogFor(previewLanguage), surface, previewLanguage),
      )
        .filter((s) => s.id !== "admin")
        .map((s) => ({ ...s, items: s.items.filter((i) => i.key !== "acp") }))
        .filter((s) => s.items.length)
    : [];
  const reset = async () => {
    setBusy(true);
    try {
      const data = await clientMenusApi.defaults();
      update(data[surfaceKey]);
    } catch (e) {
      setError(apiErrorMessage(e, t("clientMenus.failed"), t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={styles.page}>
      <Alert type="info" showIcon message={t("clientMenus.description")} />
      {error && (
        <Alert
          type="error"
          showIcon
          message={error}
          action={
            <Popconfirm
              title={t("clientMenus.reloadConfirm")}
              onConfirm={() => setReload((n) => n + 1)}
            >
              <Button>{t("common.retry")}</Button>
            </Popconfirm>
          }
        />
      )}
      {status && (
        <div role="status">
          <Alert type="success" showIcon message={status} />
        </div>
      )}
      <div className={styles.toolbar}>
        <Space wrap>
          <Tabs
            activeKey={surfaceKey}
            onChange={(key) => setSurfaceKey(key as "pc" | "h5")}
            items={[
              { key: "pc", label: t("clientMenus.pc") },
              { key: "h5", label: t("clientMenus.h5") },
            ]}
          />
          <Tag>
            {dirty
              ? t("clientMenus.unsaved")
              : state &&
                JSON.stringify(state.draft) !== JSON.stringify(state.published)
              ? t("clientMenus.draft")
              : t("clientMenus.live")}
          </Tag>
        </Space>
        <Space wrap>
          <Button
            disabled={!state || busy}
            onClick={() => setPublishedPreview(true)}
          >
            {t("clientMenus.viewPublished")}
          </Button>
          <Popconfirm
            key={surfaceKey}
            title={t("clientMenus.resetConfirm")}
            onConfirm={reset}
          >
            <Button disabled={busy || !config}>{t("clientMenus.reset")}</Button>
          </Popconfirm>
          <Button
            loading={busy}
            disabled={!config}
            onClick={() => void save(false)}
          >
            {t("clientMenus.save")}
          </Button>
          <Popconfirm
            title={t("clientMenus.publishConfirm")}
            onConfirm={() => save(true)}
          >
            <Button type="primary" disabled={busy || !config}>
              {t("clientMenus.publish")}
            </Button>
          </Popconfirm>
        </Space>
      </div>
      {publishedPreview && (
        <Suspense fallback={<PageLoading />}>
          <PublishedClientPreview
            initialSurface={surfaceKey}
            onClose={() => setPublishedPreview(false)}
          />
        </Suspense>
      )}
      {surface && (
        <div className={styles.columns}>
          <div className={styles.editor}>
            {surfaceKey === "h5" && (
              <Card size="small">
                <Space>
                  <Switch
                    aria-label={t("clientMenus.h5Visible")}
                    checked={surface.menu_visible}
                    disabled={busy}
                    onChange={(menu_visible) =>
                      update({ ...surface, menu_visible })
                    }
                  />
                  {t("clientMenus.h5Visible")}
                </Space>
              </Card>
            )}
            <Typography.Text type="secondary">
              {t("clientMenus.dragHint")}
            </Typography.Text>
            <div className={styles.menuTree}>
              <div className={styles.treeHeading}>
                {t("clientMenus.menuHierarchy")}
              </div>
              <MenuSortList
                ids={clientMenuRootOrder(surface)}
                label={(id) =>
                  surface.groups.find((g) => g.id === id)?.name ??
                  label(surface.items.find((item) => item.key === id)!)
                }
                disabled={busy}
                renderChildren={(id) =>
                  !surface.groups.some(
                    (group) => group.id === id,
                  ) ? undefined : collapsedGroups.has(id) ? null : (
                    <div
                      className={styles.treeChildren}
                      id={`menu-children-${id}`}
                    >
                      {surface.items.some((item) => item.group === id) ? (
                        renderItems(id)
                      ) : (
                        <div className={styles.emptyGroup}>
                          {t("clientMenus.emptyGroup")}
                        </div>
                      )}
                    </div>
                  )
                }
                onReorder={(ids) =>
                  update({
                    ...surface,
                    root_order: ids,
                  })
                }
                render={(id) => {
                  const group = surface.groups.find((g) => g.id === id);
                  if (!group)
                    return renderItem(
                      surface.items.find((item) => item.key === id)!,
                    );
                  return (
                    <div className={styles.group}>
                      <div className={styles.groupHeader}>
                        <button
                          type="button"
                          className={styles.groupToggle}
                          aria-expanded={!collapsedGroups.has(id)}
                          aria-controls={`menu-children-${id}`}
                          onClick={() =>
                            setCollapsedGroups((previous) => {
                              const next = new Set(previous);
                              if (next.has(id)) next.delete(id);
                              else next.add(id);
                              return next;
                            })
                          }
                        >
                          {collapsedGroups.has(id) ? (
                            <ChevronRight size={16} />
                          ) : (
                            <ChevronDown size={16} />
                          )}
                          <Folder size={17} />
                          <strong>
                            {i18n.language.startsWith("zh")
                              ? group.name
                              : group.name_en}
                          </strong>
                          <span className={styles.childCount}>
                            {t("clientMenus.childCount", {
                              count: surface.items.filter(
                                (item) => item.group === id,
                              ).length,
                            })}
                          </span>
                        </button>
                        <Space>
                          <Switch
                            checked={group.enabled}
                            disabled={busy}
                            aria-label={t("clientMenus.enableItem", {
                              name: group.name,
                            })}
                            onChange={(enabled) =>
                              update({
                                ...surface,
                                groups: surface.groups.map((g) =>
                                  g.id === id ? { ...g, enabled } : g,
                                ),
                                items: surface.items.map((item) =>
                                  item.group === id
                                    ? { ...item, enabled }
                                    : item,
                                ),
                              })
                            }
                          />
                          <Button
                            disabled={busy}
                            onClick={() => editGroup(group)}
                            aria-label={t("clientMenus.editItem", {
                              name: group.name,
                            })}
                          >
                            {t("common.edit")}
                          </Button>
                          <Popconfirm
                            title={t("clientMenus.deleteGroupConfirm")}
                            onConfirm={() =>
                              update({
                                ...surface,
                                groups: surface.groups.filter(
                                  (g) => g.id !== id,
                                ),
                                items: surface.items.map((i) =>
                                  i.group === id ? { ...i, group: null } : i,
                                ),
                              })
                            }
                          >
                            <Button danger disabled={busy}>
                              {t("common.delete")}
                            </Button>
                          </Popconfirm>
                        </Space>
                      </div>
                    </div>
                  );
                }}
              />
            </div>
            <Space wrap>
              <Button
                disabled={busy || surface.groups.length >= 24}
                onClick={() => editGroup()}
              >
                {t("clientMenus.addGroup")}
              </Button>
              <Button
                disabled={
                  busy ||
                  surface.items.filter((item) => item.type === "web").length >=
                    24
                }
                onClick={addWebMenu}
              >
                {t("clientMenus.addWebMenu")}
              </Button>
            </Space>
          </div>
          <Card
            title={t("clientMenus.preview")}
            className={styles.preview}
            extra={
              <Select
                aria-label={t("clientMenus.previewLanguage")}
                value={previewLanguage}
                onChange={setPreviewLanguage}
                options={[
                  { value: "zh", label: "中文" },
                  { value: "en", label: "English" },
                ]}
              />
            }
          >
            <p>{t("clientMenus.previewHint")}</p>
            {surfaceKey === "h5" && !surface.menu_visible ? (
              <p>{t("clientMenus.hiddenPreview")}</p>
            ) : (
              <nav aria-label={t("clientMenus.preview")}>
                {preview.map((section, index) => (
                  <div key={section.id || index}>
                    {section.id && (
                      <h3 className={styles.previewGroupTitle}>
                        <ChevronDown size={14} />
                        <Folder size={16} />
                        {navSectionLabel(section, (key) =>
                          t(key, { lng: previewLanguage }),
                        )}
                      </h3>
                    )}
                    <div
                      className={
                        section.id ? styles.previewChildren : undefined
                      }
                    >
                      {section.items.map((item) => (
                        <div key={item.key} className={styles.previewItem}>
                          {item.icon}
                          <span>
                            {item.label ??
                              t(item.labelKey, { lng: previewLanguage })}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </nav>
            )}
          </Card>
        </div>
      )}
      <Modal
        open={editing !== null}
        title={t(
          editing?.kind === "group" ? "clientMenus.group" : "clientMenus.item",
        )}
        onCancel={() => setEditing(null)}
        onOk={() => void submitEdit().catch(() => {})}
        destroyOnClose
      >
        <Form form={form} layout="vertical">
          {(["name", "name_en"] as const).map((field) => (
            <Form.Item
              key={field}
              name={field}
              label={t(`clientMenus.${field}`)}
              dependencies={[field === "name" ? "name_en" : "name"]}
              rules={[
                { max: 80 },
                ({ getFieldValue }) => ({
                  validator(_, value: string) {
                    const other = getFieldValue(
                      field === "name" ? "name_en" : "name",
                    );
                    return editing?.kind === "group" ||
                      editingWeb ||
                      other?.trim()
                      ? value?.trim()
                        ? Promise.resolve()
                        : Promise.reject(
                            new Error(t("clientMenus.namesRequired")),
                          )
                      : Promise.resolve();
                  },
                }),
              ]}
            >
              <Input maxLength={80} />
            </Form.Item>
          ))}
          {editing?.kind === "item" && (
            <>
              {!editingWeb && (
                <Typography.Paragraph type="secondary">
                  {t("clientMenus.namesHint")}
                </Typography.Paragraph>
              )}
              {editingWeb && (
                <>
                  <Form.Item
                    name="url"
                    label={t("clientMenus.webUrl")}
                    rules={[
                      { required: true, message: t("clientMenus.invalidUrl") },
                      { max: 2048 },
                      {
                        validator: (_, value: string) =>
                          safeWebMenuUrl(value)
                            ? Promise.resolve()
                            : Promise.reject(
                                new Error(t("clientMenus.invalidUrl")),
                              ),
                      },
                    ]}
                  >
                    <Input
                      placeholder="https://example.com/app"
                      maxLength={2048}
                    />
                  </Form.Item>
                  <Form.Item
                    name="open_mode"
                    label={t("clientMenus.openMode")}
                    rules={[{ required: true }]}
                  >
                    <Select
                      options={[
                        { value: "embed", label: t("clientMenus.embedMode") },
                        {
                          value: "new_tab",
                          label: t("clientMenus.newTabMode"),
                        },
                      ]}
                    />
                  </Form.Item>
                  <Typography.Paragraph type="secondary">
                    {t("clientMenus.embedHint")}
                  </Typography.Paragraph>
                </>
              )}
              <Form.Item name="icon" label={t("clientMenus.icon")}>
                <Select
                  options={[
                    { value: "", label: t("clientMenus.default") },
                    ...Object.keys(menuIcons).map((key) => ({
                      value: key,
                      label: (
                        <Space>
                          {menuIcon(key)}
                          {t(`clientMenus.icons.${key}`)}
                        </Space>
                      ),
                    })),
                  ]}
                />
              </Form.Item>
              <Form.Item name="group" label={t("clientMenus.group")}>
                <Select
                  disabled={editing.id === "chat"}
                  options={[
                    { value: "", label: t("clientMenus.topLevel") },
                    ...(surface?.groups || []).map((g) => ({
                      value: g.id,
                      label: g.name,
                    })),
                  ]}
                />
              </Form.Item>
            </>
          )}
        </Form>
      </Modal>
    </div>
  );
}
