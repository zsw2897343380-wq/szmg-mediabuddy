import { useParams } from "react-router-dom";
import { Button, Result } from "antd";
import { useTranslation } from "react-i18next";
import { CLIENT_MENUS_CHANGED } from "../../api/modules/clientMenus";
import { useClientMenuPublication } from "../../hooks/useClientMenus";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { isDyxzEmbedded } from "../../api/embeddedSession";
import { safeWebMenuUrl } from "../../utils/webMenuUrl";
import PageLoading from "../../components/PageLoading";
import ClientWebView from "./ClientWebView";

/** Resolve only published menu IDs, never a URL supplied by the route or query. */
export default function ClientWebPage() {
  const { menuId } = useParams();
  const { t } = useTranslation();
  const user = useCurrentUser();
  const { config, loading, error } = useClientMenuPublication();
  const embedded = isDyxzEmbedded();
  const surface = config?.[embedded ? "h5" : "pc"];
  const item = surface?.items.find(
    (entry) => entry.key === menuId && entry.type === "web",
  );
  const url = safeWebMenuUrl(item?.url);
  if (!config && loading) return <PageLoading />;
  if (!config && error)
    return (
      <Result
        status="warning"
        title={t("clientMenus.failed")}
        extra={
          <Button
            onClick={() =>
              window.dispatchEvent(new Event(CLIENT_MENUS_CHANGED))
            }
          >
            {t("common.retry")}
          </Button>
        }
      />
    );
  if (
    !user ||
    !item?.enabled ||
    !url ||
    (embedded && !surface?.menu_visible) ||
    (item.group &&
      !surface?.groups.some(
        (group) => group.id === item.group && group.enabled,
      ))
  )
    return <Result status="404" title={t("clientMenus.webUnavailable")} />;

  return <ClientWebView item={item} />;
}
