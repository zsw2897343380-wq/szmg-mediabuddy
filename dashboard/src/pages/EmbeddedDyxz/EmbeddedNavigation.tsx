import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import type { OctopUser } from "../../api/modules/auth";
import { useServerCapabilities } from "../../hooks/useServerCapabilities";
import {
  buildNavSections,
  navSectionLabel,
  type NavSection,
} from "../../layouts/sidebarNav";
import styles from "./index.module.less";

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
      {
        key: "knowledge-bases",
        path: "/knowledge-bases",
        labelKey: "nav.knowledgeBases",
        icon: null,
      },
    ],
  },
];

interface Props {
  user: OctopUser | null;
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
      {sections.map((section, index) => (
        <div key={section.id || index}>
          {navSectionLabel(section, t) && (
            <h3>{navSectionLabel(section, t)}</h3>
          )}
          {section.items.map((item) => (
            <button
              type="button"
              key={item.key}
              disabled={disabled}
              aria-current={pathname === item.path ? "page" : undefined}
              onClick={() => onNavigate(item.path)}
            >
              {item.icon}
              <span>{t(item.labelKey)}</span>
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}

function AuthenticatedNavigation({ user, ...props }: Props) {
  const { mobileEnabled } = useServerCapabilities();
  return (
    <NavigationItems
      {...props}
      sections={buildNavSections(user, { mobileEnabled })}
    />
  );
}

export default function EmbeddedNavigation(props: Props) {
  return props.user ? (
    <AuthenticatedNavigation {...props} />
  ) : (
    <NavigationItems {...props} sections={guestSections} />
  );
}
