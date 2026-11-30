import { lazy, Suspense, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Glasses, Hammer, Link2 } from "lucide-react";
import PageLoading from "../../components/PageLoading";
import PageShell from "../../layouts/PageShell";
import { useAgent } from "../../context/AgentContext";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { navAllowed, userCanAny } from "../../utils/permissions";
import { useClientMenus } from "../../hooks/useClientMenus";
import { isDyxzEmbedded } from "../../api/embeddedSession";
import { menuIcon } from "../../layouts/clientMenus";
import styles from "./index.module.less";
import {
  CapabilityHeaderContext,
  type CapabilityResource,
} from "./HeaderActions";

const ExpertsPage = lazy(() => import("../Experts"));
const ConnectorsPage = lazy(() => import("../Agent/Connectors"));
const SkillPackagesPage = lazy(() => import("../SkillPackages"));
const SkillCatalog = lazy(() => import("./SkillCatalog"));

export default function CapabilityCenter() {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const user = useCurrentUser();
  const menus = useClientMenus();
  const embedded = isDyxzEmbedded();
  const surface =
    !embedded && user?.role === "admin"
      ? undefined
      : menus?.[embedded ? "h5" : "pc"];
  const { activeAgentId } = useAgent();
  const [headerElement, setHeaderElement] = useState<HTMLDivElement | null>(
    null,
  );
  const canSkills = userCanAny(user, [
    "skills",
    "skill_builtin",
    "skill_market",
  ]);
  const canPackages = navAllowed(user, "skill-packages");
  const active: CapabilityResource =
    pathname === "/connectors"
      ? "connectors"
      : pathname === "/skills" || pathname === "/skill-packages"
      ? "skills"
      : "experts";
  const headerContext = useMemo(
    () => ({ element: headerElement, resource: active }),
    [headerElement, active],
  );
  const availableTabs = [
    ...(navAllowed(user, "experts")
      ? [
          {
            key: "experts",
            path: "/experts",
            label: "nav.experts",
            Icon: Glasses,
          },
        ]
      : []),
    ...(canSkills || canPackages
      ? [
          {
            key: "skills",
            path: "/skills",
            label: "nav.skills",
            Icon: Hammer,
          },
        ]
      : []),
    ...(navAllowed(user, "connectors")
      ? [
          {
            key: "connectors",
            path: "/connectors",
            label: "nav.connectors",
            Icon: Link2,
          },
        ]
      : []),
  ];
  const tabs = surface
    ? surface.items.flatMap((item) => {
        const tab = availableTabs.find((entry) => entry.key === item.key);
        if (
          !tab ||
          !item.enabled ||
          (item.group &&
            !surface.groups.find((group) => group.id === item.group)?.enabled)
        )
          return [];
        return [
          {
            ...tab,
            name:
              (i18n.language.startsWith("zh") ? item.name : item.name_en) ||
              t(tab.label),
            icon: menuIcon(item.icon),
          },
        ];
      })
    : availableTabs.map((tab) => ({
        ...tab,
        name: t(tab.label),
        icon: undefined,
      }));
  return (
    <CapabilityHeaderContext.Provider value={headerContext}>
      <div className={styles.center}>
        <header className={styles.header}>
          <nav className={styles.tabs} aria-label={t("capabilityCenter.title")}>
            {tabs.map(({ key, path, name, icon, Icon }) => (
              <Link
                key={key}
                to={path}
                aria-current={active === key ? "page" : undefined}
              >
                {icon ?? <Icon size={19} aria-hidden />}
                {name}
              </Link>
            ))}
          </nav>
          <div ref={setHeaderElement} className={styles.headerPortal} />
          {active === "skills" &&
            pathname === "/skill-packages" &&
            (canSkills || canPackages) && (
              <div className={styles.headerActions}>
                <Link to="/skills">{t("capabilityCenter.agentSkills")}</Link>
              </div>
            )}
        </header>
        <div className={styles.content}>
          <section className={styles.panel} aria-label={t(`nav.${active}`)}>
            <Suspense fallback={<PageLoading />}>
              {active === "experts" ? (
                <ExpertsPage embedded />
              ) : active === "connectors" ? (
                <ConnectorsPage embedded />
              ) : pathname === "/skill-packages" ? (
                <SkillPackagesPage />
              ) : (
                <PageShell
                  title={t("nav.skills")}
                  agentScoped
                  hideManaged
                  embedded
                  fill
                >
                  <SkillCatalog agentId={activeAgentId} />
                </PageShell>
              )}
            </Suspense>
          </section>
        </div>
      </div>
    </CapabilityHeaderContext.Provider>
  );
}
