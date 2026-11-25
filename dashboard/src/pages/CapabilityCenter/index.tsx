import { lazy, Suspense, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Glasses, Hammer, Link2 } from "lucide-react";
import PageLoading from "../../components/PageLoading";
import PageShell from "../../layouts/PageShell";
import { useAgent } from "../../context/AgentContext";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { navAllowed, userCanAny } from "../../utils/permissions";
import styles from "./index.module.less";
import {
  CapabilityHeaderContext,
  type CapabilityResource,
} from "./HeaderActions";

const ExpertsPage = lazy(() => import("../Experts"));
const ConnectorsPage = lazy(() => import("../Agent/Connectors"));
const SkillPackagesPage = lazy(() => import("../SkillPackages"));
const SkillsTabs = lazy(() => import("../Agent/Skills/components/SkillsTabs"));

export default function CapabilityCenter() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const user = useCurrentUser();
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
  const tabs = [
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
            path: canSkills ? "/skills" : "/skill-packages",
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
  return (
    <CapabilityHeaderContext.Provider value={headerContext}>
      <div className={styles.center}>
        <header className={styles.header}>
          <nav className={styles.tabs} aria-label={t("capabilityCenter.title")}>
            {tabs.map(({ key, path, label, Icon }) => (
              <Link
                key={key}
                to={path}
                aria-current={active === key ? "page" : undefined}
              >
                <Icon size={19} aria-hidden />
                {t(label)}
              </Link>
            ))}
          </nav>
          <div ref={setHeaderElement} className={styles.headerPortal} />
          {active === "skills" && canSkills && canPackages && (
            <div className={styles.headerActions}>
              <Link
                to={
                  pathname === "/skill-packages" ? "/skills" : "/skill-packages"
                }
              >
                {t(
                  pathname === "/skill-packages"
                    ? "capabilityCenter.agentSkills"
                    : "capabilityCenter.skillPackages",
                )}
              </Link>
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
                <SkillPackagesPage embedded />
              ) : (
                <PageShell
                  title={t("nav.skills")}
                  agentScoped
                  hideManaged
                  embedded
                >
                  <SkillsTabs agentId={activeAgentId} discovery />
                </PageShell>
              )}
            </Suspense>
          </section>
        </div>
      </div>
    </CapabilityHeaderContext.Provider>
  );
}
