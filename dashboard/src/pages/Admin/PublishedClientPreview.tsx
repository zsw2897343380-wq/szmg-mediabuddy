import { useState } from "react";
import { Alert, Button, Modal, Result, Space, Tabs, Tag } from "antd";
import { ExternalLink, RotateCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CLIENT_MENUS_CHANGED } from "../../api/modules/clientMenus";
import { useClientMenuPublication } from "../../hooks/useClientMenus";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { usePluginApps } from "../../hooks/usePluginApps";
import { useServerCapabilities } from "../../hooks/useServerCapabilities";
import {
  applyClientMenus,
  clientMenuCatalog,
  clientNavigationSections,
} from "../../layouts/clientMenus";
import { isPluginAppNavKey, navSectionLabel } from "../../layouts/sidebarNav";
import { publicUrl } from "../../utils/publicUrl";
import PageLoading from "../../components/PageLoading";
import ClientWebView from "../ClientWebPage/ClientWebView";
import styles from "./PublishedClientPreview.module.less";

interface Props {
  initialSurface: "pc" | "h5";
  onClose: () => void;
}

export default function PublishedClientPreview({
  initialSurface,
  onClose,
}: Props) {
  const { t, i18n } = useTranslation();
  const user = useCurrentUser();
  const { mobileEnabled } = useServerCapabilities();
  const pluginApps = usePluginApps(user?.id);
  // Read the same public endpoint as clients, independently of the editor's draft.
  const { config, loading, error } = useClientMenuPublication();
  const [surfaceKey, setSurfaceKey] = useState(initialSurface);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const surface = config?.[surfaceKey];
  const configured = new Set(surface?.items.map((item) => item.key));
  const sections = clientNavigationSections(
    applyClientMenus(
      clientMenuCatalog(user, mobileEnabled, {
        pluginApps,
        locale: i18n.language,
      }),
      surface,
      i18n.language,
    ),
  )
    .filter((section) => section.id !== "admin")
    .map((section) => ({
      ...section,
      items: section.items.filter(
        (item) =>
          item.key !== "acp" &&
          (configured.has(item.key) ||
            isPluginAppNavKey(item.key) ||
            item.key === "capability-center"),
      ),
    }))
    .filter((section) => section.items.length);
  const entries = sections.flatMap((section) => section.items);
  const webItems = new Map(
    surface?.items
      .filter((item) => item.type === "web")
      .map((item) => [item.key, item]),
  );
  const hidden = surfaceKey === "h5" && !surface?.menu_visible;
  const available = hidden
    ? entries.filter((item) => webItems.has(item.key))
    : entries;
  const selected =
    available.find((item) => item.key === selectedKey) ??
    available.find((item) => webItems.has(item.key)) ??
    available[0];
  const webItem = selected && webItems.get(selected.key);
  const refresh = () => window.dispatchEvent(new Event(CLIENT_MENUS_CHANGED));
  const label = (item: (typeof entries)[number]) =>
    item.label ?? t(item.labelKey);

  return (
    <Modal
      open
      title={t("clientMenus.viewPublished")}
      width={1400}
      style={{ top: 16 }}
      onCancel={onClose}
      footer={
        <Button onClick={onClose}>{t("clientMenus.backToManagement")}</Button>
      }
    >
      <div className={styles.page}>
        <Alert
          type="info"
          showIcon
          message={t("clientMenus.publishedPreviewHint")}
        />
        <div className={styles.toolbar}>
          <Tabs
            activeKey={surfaceKey}
            onChange={(key) => {
              setSurfaceKey(key as "pc" | "h5");
              setSelectedKey(null);
            }}
            items={[
              { key: "pc", label: t("clientMenus.pc") },
              { key: "h5", label: t("clientMenus.h5") },
            ]}
          />
          <Space wrap>
            {!loading && !error && config && (
              <Tag color="green">{t("clientMenus.live")}</Tag>
            )}
            <Button
              icon={<RotateCw size={16} />}
              loading={loading}
              onClick={refresh}
            >
              {t("clientMenus.refreshPublished")}
            </Button>
          </Space>
        </div>
        {loading ? (
          <PageLoading />
        ) : error || !config ? (
          <Result
            status="warning"
            title={t("clientMenus.failed")}
            extra={<Button onClick={refresh}>{t("common.retry")}</Button>}
          />
        ) : (
          <>
            {hidden && (
              <Alert
                type="warning"
                showIcon
                message={t("clientMenus.hiddenPreview")}
                description={t("clientMenus.hiddenWebTestHint")}
              />
            )}
            <div className={styles.workspace}>
              <nav
                className={styles.navigation}
                aria-label={t(
                  hidden
                    ? "clientMenus.publishedWebTests"
                    : "clientMenus.publishedNavigation",
                )}
              >
                {hidden ? (
                  <>
                    <h3>{t("clientMenus.publishedWebTests")}</h3>
                    {available.map((item) => (
                      <button
                        type="button"
                        key={item.key}
                        aria-current={
                          selected?.key === item.key ? "page" : undefined
                        }
                        onClick={() => setSelectedKey(item.key)}
                      >
                        {item.icon}
                        <span>{label(item)}</span>
                      </button>
                    ))}
                  </>
                ) : (
                  sections.map((section, index) => (
                    <div key={section.id || index}>
                      {navSectionLabel(section, t) && (
                        <h3>{navSectionLabel(section, t)}</h3>
                      )}
                      {section.items.map((item) => (
                        <button
                          type="button"
                          key={item.key}
                          aria-current={
                            selected?.key === item.key ? "page" : undefined
                          }
                          onClick={() => setSelectedKey(item.key)}
                        >
                          {item.icon}
                          <span>{label(item)}</span>
                        </button>
                      ))}
                    </div>
                  ))
                )}
              </nav>
              <div className={styles.content}>
                {webItem ? (
                  <>
                    <div className={styles.address}>
                      <Tag>
                        {t(
                          webItem.open_mode === "new_tab"
                            ? "clientMenus.newTabMode"
                            : "clientMenus.embedMode",
                        )}
                      </Tag>
                      <span>{webItem.url}</span>
                    </div>
                    <div
                      className={
                        surfaceKey === "h5" ? styles.phone : styles.client
                      }
                    >
                      <ClientWebView
                        key={`${surfaceKey}:${webItem.key}`}
                        item={webItem}
                      />
                    </div>
                  </>
                ) : selected ? (
                  <Result
                    status="info"
                    title={label(selected)}
                    subTitle={t("clientMenus.builtinPreviewHint")}
                    extra={
                      <Button
                        type="primary"
                        icon={<ExternalLink size={16} />}
                        href={publicUrl(
                          `${surfaceKey === "h5" ? "/embed/dyxz" : ""}${
                            selected.path
                          }`,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {t("clientMenus.openClientPage")}
                      </Button>
                    }
                  />
                ) : (
                  <Result
                    status="info"
                    title={t("clientMenus.noPublishedMenus")}
                  />
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
