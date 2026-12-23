import { Alert } from "antd";
import { useTranslation } from "react-i18next";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import ConnectorsPage from "../Agent/Connectors";

export default function SharedConnectorsPage() {
  const { t } = useTranslation();
  const user = useCurrentUser();
  if (user?.role !== "admin") {
    return <Alert type="warning" message={t("common.noPermission")} />;
  }
  return <ConnectorsPage company />;
}
