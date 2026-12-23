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
  menuIcon,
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

// Keep H5 capabilities together even when published in separate menu groups.
function embeddedSections(sections: NavSection[]): NavSection[] {
  const keys = new Set(["experts", "skills", "connectors"]);

  const children = sections.flatMap((section) =>
    section.items.filter((item) => keys.has(item.key)),
  );
  if (!children.length) return sections;
  const title = sections.find((section) => section.id === "c_capabilities")
    ?.title;
  const grouped: NavSection[] = [];
  for (const section of sections) {
    const items = section.items.filter((item) => !keys.has(item.key));
    if (section.items.includes(children[0])) {
      const first = section.items.indexOf(children[0]);
      if (first)
        grouped.push({ ...section, items: section.items.slice(0, first) });
      grouped.push({ id: "c_capabilities", title, items: children });
      items.splice(0, first);
    }
    if (items.length) grouped.push({ ...section, items });
  }
  return clientNavigationSections(grouped);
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
      {embeddedSections(sections).map((section, index) => (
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
  const catalog = clientMenuCatalog(user, mobileEnabled, {
    pluginApps,
    locale: i18n.language,
  });
  // H5 offers published resources, separate from the PC management pages.
  const shared =
    props.config?.items.filter((item) =>
      ["experts", "skills", "connectors"].includes(item.key),
    ) ?? [];
  const keys = new Set(shared.map((item) => item.key));
  const sections = catalog.map((section) => ({
    ...section,
    items: section.items.filter((item) => !keys.has(item.key)),
  }));
  sections.push({
    id: "optional",
    items: shared.map(({ key }) => ({
      key,
      path: "/" + key,
      labelKey: "nav." + key,
      icon: menuIcon(
        key === "experts" ? "bot" : key === "skills" ? "sparkles" : "puzzle",
      ),
    })),
  });
  return (
    <NavigationItems
      {...props}
      sections={applyClientMenus(sections, props.config, i18n.language)}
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
