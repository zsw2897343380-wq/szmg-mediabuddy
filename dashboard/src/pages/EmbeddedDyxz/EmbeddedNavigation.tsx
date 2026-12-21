import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import type { OctopUser } from "../../api/modules/auth";
import { usePluginApps } from "../../hooks/usePluginApps";
import { useServerCapabilities } from "../../hooks/useServerCapabilities";
import { navSectionLabel, type NavSection } from "../../layouts/sidebarNav";
import styles from "./index.module.less";
import {
  applyClientMenus,
  clientMenuCatalog,
  clientNavigationSections,
} from "../../layouts/clientMenus";
import type { MenuSurface } from "../../api/modules/clientMenus";

const guestSections: NavSection[] = [
  {
    items: [
      {
        key: "chat",
        path: "/assistants",
        labelKey: "nav.assistant",
        icon: null,
      },
      {
        key: "experts",
        path: "/experts",
        labelKey: "capabilityCenter.title",
        icon: null,
      },
      { key: "tasks", path: "/tasks", labelKey: "nav.tasks", icon: null },
      { key: "library", path: "/library", labelKey: "nav.library", icon: null },
      {
        key: "knowledge-bases",
        path: "/knowledge-bases",
        labelKey: "nav.knowledgeBases",
        icon: null,
      },
    ],
  },
  {
    id: "optional",
    items: [
      { key: "skills", path: "/skills", labelKey: "nav.skills", icon: null },
      {
        key: "connectors",
        path: "/connectors",
        labelKey: "nav.connectors",
        icon: null,
      },
    ],
  },
];

interface Props {
  user: OctopUser | null;
  config?: MenuSurface;
  disabled: boolean;
  onNavigate: (path: string) => void;
}

function NavigationItems({
  sections,
  disabled,
  onNavigate,
}: Omit<Props, "user"> & { sections: NavSection[] }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  return (
    <nav aria-label={t("embedded.features")} className={styles.featureNav}>
      {clientNavigationSections(sections).map((section, index) => (
        <div key={section.id || index}>
          {navSectionLabel(section, t) && (
            <h3>{navSectionLabel(section, t)}</h3>
          )}
          {section.items.map((item) => {
            const NavigationElement = item.externalUrl ? "a" : "button";
            return (
              <NavigationElement
                type={item.externalUrl ? undefined : "button"}
                href={item.externalUrl}
                target={item.externalUrl ? "_blank" : undefined}
                rel={item.externalUrl ? "noopener noreferrer" : undefined}
                key={item.key}
                disabled={item.externalUrl ? undefined : disabled}
                aria-disabled={disabled || undefined}
                tabIndex={disabled ? -1 : undefined}
                aria-current={
                  pathname === item.path || item.activePaths?.includes(pathname)
                    ? "page"
                    : undefined
                }
                onClick={(event) => {
                  if (disabled) event.preventDefault();
                  else if (!item.externalUrl) onNavigate(item.path);
                }}
              >
                {item.icon}
                <span>{item.label ?? t(item.labelKey)}</span>
              </NavigationElement>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function AuthenticatedNavigation({ user, ...props }: Props) {
  const { mobileEnabled } = useServerCapabilities();
  const pluginApps = usePluginApps(user?.id);
  const { i18n } = useTranslation();
  return (
    <NavigationItems
      {...props}
      sections={applyClientMenus(
        clientMenuCatalog(user, mobileEnabled, {
          pluginApps,
          locale: i18n.language,
        }),
        props.config,
        i18n.language,
      )}
    />
  );
}

export default function EmbeddedNavigation(props: Props) {
  const { i18n } = useTranslation();
  return props.user ? (
    <AuthenticatedNavigation {...props} />
  ) : (
    <NavigationItems
      {...props}
      sections={applyClientMenus(guestSections, props.config, i18n.language)}
    />
  );
}
