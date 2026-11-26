import { ConfigProvider, theme } from "antd";
import { useEffect } from "react";
import zhCN from "antd/locale/zh_CN";
import enUS from "antd/locale/en_US";
import { useTranslation } from "react-i18next";
import { AntdAppProvider } from "../../components/AntdAppProvider";
import EmbeddedDyxz from ".";
import "./mobile.less";

/** Independent H5 theme and shell; business routes reuse dashboard permissions. */
export default function EmbeddedApp() {
  const { i18n } = useTranslation();
  useEffect(() => {
    document.documentElement.setAttribute("data-octop-embedded", "");
    return () =>
      document.documentElement.removeAttribute("data-octop-embedded");
  }, []);
  return (
    <div data-embedded-theme="light">
      <ConfigProvider
        prefixCls="octop"
        locale={i18n.language.startsWith("zh") ? zhCN : enUS}
        theme={{
          algorithm: theme.defaultAlgorithm,
          token: { colorPrimary: "#7859ee", borderRadius: 12 },
        }}
      >
        <AntdAppProvider>
          <EmbeddedDyxz />
        </AntdAppProvider>
      </ConfigProvider>
    </div>
  );
}
