import { useState } from "react";
import { Button, Result, Space } from "antd";
import { ExternalLink, RotateCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ClientMenuItem } from "../../api/modules/clientMenus";
import { safeWebMenuUrl } from "../../utils/webMenuUrl";
import styles from "./index.module.less";

/** The published preview and the real client use the same embed restrictions. */
export default function ClientWebView({ item }: { item: ClientMenuItem }) {
  const { t, i18n } = useTranslation();
  const [reload, setReload] = useState(0);
  const url = safeWebMenuUrl(item.url);
  if (!url)
    return <Result status="404" title={t("clientMenus.webUnavailable")} />;
  const title = i18n.language.startsWith("zh")
    ? item.name
    : item.name_en || item.name;
  const newTab = (
    <Button
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      icon={<ExternalLink size={16} />}
    >
      {t("clientMenus.newTabMode")}
    </Button>
  );
  const mixedContent =
    window.location.protocol === "https:" && new URL(url).protocol === "http:";
  return (
    <section className={styles.page} aria-label={title}>
      <header className={styles.toolbar}>
        <strong>{title}</strong>
        <Space wrap>
          {item.open_mode !== "new_tab" && !mixedContent && (
            <Button
              onClick={() => setReload((value) => value + 1)}
              icon={<RotateCw size={16} />}
            >
              {t("clientMenus.refreshPage")}
            </Button>
          )}
          {newTab}
        </Space>
      </header>
      {item.open_mode === "new_tab" || mixedContent ? (
        <Result
          status="info"
          title={t(
            mixedContent
              ? "clientMenus.mixedContent"
              : "clientMenus.openExternally",
          )}
          extra={newTab}
        />
      ) : (
        <>
          <iframe
            key={`${item.key}:${url}:${reload}`}
            title={title}
            src={url}
            className={styles.frame}
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"
            referrerPolicy="no-referrer"
            allowFullScreen
          />
          <p className={styles.hint}>{t("clientMenus.frameHint")}</p>
        </>
      )}
    </section>
  );
}
