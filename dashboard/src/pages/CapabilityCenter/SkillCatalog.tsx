import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Checkbox, Empty, Input, Modal, Spin } from "antd";
import { Check, FileCode2, Plus, RefreshCw, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { skillPackagesApi } from "../../api/modules/skillPackages";
import type {
  SkillPackageDetail,
  SkillPackageSkill,
  SkillPackageSkillDetail,
} from "../../api/types/skillPackage";
import { useAgent } from "../../context/AgentContext";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { userCan } from "../../utils/permissions";
import { apiErrorMessage } from "../../utils/apiError";
import Markdown from "../../components/Markdown/LazyMarkdown";
import SkillsTabs from "../Agent/Skills/components/SkillsTabs";
import InstalledSkillsTab from "../Agent/Skills/components/InstalledSkillsTab";
import { useSkills } from "../Agent/Skills/useSkills";
import SkillHubTab from "../Agent/Skills/components/SkillHubTab";
import { supportsHostSkillPackagesFromConfig } from "../Experts/components/agentBackendForm";
import { CapabilityHeaderActions } from "./HeaderActions";
import CatalogImport from "./CatalogImport";
import styles from "./SkillCatalog.module.less";

type Section =
  | "recommended"
  | "market"
  | "trending"
  | "hot"
  | "newest"
  | "builtin";
type Entry = { pack: SkillPackageDetail; skill: SkillPackageSkill };

function SystemSkills({ agentId }: { agentId: string | null }) {
  const { t } = useTranslation();
  const skills = useSkills(agentId, { enabled: !!agentId });
  return agentId ? (
    <InstalledSkillsTab agentId={agentId} kind="builtin" {...skills} />
  ) : (
    <Empty description={t("skills.noAgentSelected")} />
  );
}

export default function SkillCatalog({ agentId }: { agentId: string | null }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useCurrentUser();
  const { agents } = useAgent();
  const canPackages = userCan(user, "skill_packages");
  const canMarket = userCan(user, "skill_market");
  const canBuiltin = userCan(user, "skill_builtin");
  const agent = agents.find((item) => item.agent_id === agentId);
  const localAgent = agentId && !agentId.startsWith("bridge:") ? agentId : null;
  const canMount =
    !!localAgent &&
    !!agent &&
    supportsHostSkillPackagesFromConfig(agent.config);
  const [section, setSection] = useState<Section>(
    canPackages ? "recommended" : canMarket ? "market" : "builtin",
  );
  const [personal, setPersonal] = useState(false);
  const [packages, setPackages] = useState<SkillPackageDetail[]>([]);
  const [mounted, setMounted] = useState<string[]>([]);
  const [mountError, setMountError] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [hideInstalled, setHideInstalled] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState<Entry | null>(null);
  const [detail, setDetail] = useState<SkillPackageSkillDetail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [mounting, setMounting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const detailGeneration = useRef(0);

  useEffect(() => {
    if (!canPackages) {
      setPackages([]);
      setMounted([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    skillPackagesApi
      .catalog()
      .then((catalog) => {
        if (!cancelled) {
          setPackages(catalog);
          setCategory((value) =>
            catalog.some((pack) => pack.id === value) ? value : "",
          );
        }
      })
      .catch((err) => {
        if (!cancelled)
          setError(apiErrorMessage(err, t("skills.packagesLoadFailed"), t));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canPackages, refresh, t]);

  useEffect(() => {
    let cancelled = false;
    setMounted([]);
    setMountError("");
    if (canPackages && canMount && localAgent) {
      skillPackagesApi
        .listMounted(localAgent)
        .then((result) => {
          if (!cancelled) setMounted(result.package_ids);
        })
        .catch((err) => {
          if (!cancelled)
            setMountError(
              apiErrorMessage(err, t("skills.packagesLoadFailed"), t),
            );
        });
    }
    return () => {
      cancelled = true;
    };
  }, [canPackages, canMount, localAgent, refresh, t]);

  useEffect(
    () => () => {
      detailGeneration.current += 1;
    },
    [],
  );
  const entries = useMemo(
    () =>
      packages.flatMap((pack) => pack.skills.map((skill) => ({ pack, skill }))),
    [packages],
  );
  const needle = query.trim().toLocaleLowerCase();
  const visible = entries.filter(
    ({ pack, skill }) =>
      (!category || pack.id === category) &&
      (!hideInstalled || !mounted.includes(pack.id)) &&
      (!needle ||
        [pack.name, skill.name, skill.slug, skill.description].some((text) =>
          text.toLocaleLowerCase().includes(needle),
        )),
  );
  const tabs: { key: Section; label: string; allowed: boolean }[] = [
    {
      key: "recommended",
      label: "skills.rankingRecommended",
      allowed: canPackages,
    },
    {
      key: "market",
      label: "capabilityCenter.skillMarket",
      allowed: canMarket,
    },
    { key: "trending", label: "skills.rankingTrending", allowed: canMarket },
    { key: "hot", label: "skills.rankingHot", allowed: canMarket },
    { key: "newest", label: "skills.rankingNewest", allowed: canMarket },
    {
      key: "builtin",
      label: "capabilityCenter.systemSkills",
      allowed: canBuiltin,
    },
  ];
  const active = tabs.some((tab) => tab.key === section && tab.allowed)
    ? section
    : tabs.find((tab) => tab.allowed)?.key;
  const openDetail = async (entry: Entry) => {
    const generation = ++detailGeneration.current;
    setSelected(entry);
    setDetail(null);
    setDetailError("");
    setDetailLoading(true);
    try {
      const result = await skillPackagesApi.getSkill(
        entry.pack.id,
        entry.skill.slug,
      );
      if (generation === detailGeneration.current) setDetail(result);
    } catch (err) {
      if (generation === detailGeneration.current)
        setDetailError(apiErrorMessage(err, t("skills.packagesLoadFailed"), t));
    } finally {
      if (generation === detailGeneration.current) setDetailLoading(false);
    }
  };
  const closeDetail = () => {
    detailGeneration.current += 1;
    setSelected(null);
  };
  const mountPackage = async () => {
    if (!selected || !localAgent || !canMount || mounting) return;
    const targetAgent = localAgent;
    setMounting(true);
    setDetailError("");
    try {
      // Re-read immediately before replacing so other mounted packages are retained.
      const current = await skillPackagesApi.listMounted(targetAgent);
      await skillPackagesApi.replaceMounted(
        targetAgent,
        Array.from(new Set([...current.package_ids, selected.pack.id])),
      );
      setRefresh((value) => value + 1);
      closeDetail();
    } catch (err) {
      setDetailError(apiErrorMessage(err, t("skills.packagesUpdateFailed"), t));
    } finally {
      setMounting(false);
    }
  };
  const onImported = useCallback(() => {
    setRefresh((value) => value + 1);
    setPersonal(false);
    setSection("recommended");
  }, []);

  return (
    <div className={styles.page}>
      <CapabilityHeaderActions resource="skills">
        <div className={styles.toolbar}>
          {canPackages && (
            <Button onClick={() => navigate("/skill-packages")}>
              {t("capabilityCenter.publicResources")}
            </Button>
          )}
          <Button onClick={() => setPersonal(!personal)}>
            {t(
              personal
                ? "skills.rankingRecommended"
                : "capabilityCenter.mySkills",
            )}
          </Button>
          {canPackages && (
            <Button
              icon={<Plus size={16} />}
              onClick={() => setImportOpen(true)}
            >
              {t("capabilityCenter.importSkill")}
            </Button>
          )}
          {!personal && active !== "builtin" && (
            <Input
              className={styles.search}
              prefix={<Search size={16} />}
              aria-label={t("capabilityCenter.searchSkills")}
              placeholder={t("capabilityCenter.searchSkills")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              allowClear
            />
          )}
          <Button
            type="text"
            icon={<RefreshCw size={16} />}
            aria-label={t("common.refresh")}
            onClick={() => setRefresh((value) => value + 1)}
          />
        </div>
      </CapabilityHeaderActions>
      {personal ? (
        <SkillsTabs key={`personal-${refresh}`} agentId={agentId} />
      ) : (
        <>
          <div
            className={styles.tabs}
            aria-label={t("capabilityCenter.skillSources")}
          >
            {tabs
              .filter((tab) => tab.allowed)
              .map((tab) => (
                <button
                  type="button"
                  key={tab.key}
                  aria-pressed={active === tab.key}
                  onClick={() => {
                    setSection(tab.key);
                    setCategory("");
                  }}
                >
                  {t(tab.label)}
                </button>
              ))}
            {active !== "builtin" && (
              <Checkbox
                className={styles.hideInstalled}
                checked={hideInstalled}
                onChange={(event) => setHideInstalled(event.target.checked)}
              >
                {t("capabilityCenter.hideInstalled")}
              </Checkbox>
            )}
          </div>
          <div className={styles.scroll}>
            {active === "recommended" ? (
              <>
                {mountError && (
                  <Alert type="warning" showIcon message={mountError} />
                )}
                <div
                  className={styles.categories}
                  aria-label={t("capabilityCenter.skillCategories")}
                >
                  {[{ id: "", name: t("experts.sceneAll") }, ...packages].map(
                    (pack) => (
                      <button
                        type="button"
                        key={pack.id}
                        aria-pressed={category === pack.id}
                        onClick={() => setCategory(pack.id)}
                      >
                        {pack.name}
                      </button>
                    ),
                  )}
                </div>
                {error ? (
                  <Alert type="error" showIcon message={error} />
                ) : loading ? (
                  <div className={styles.empty}>
                    <Spin />
                  </div>
                ) : visible.length ? (
                  <div className={styles.grid}>
                    {visible.map((entry) => (
                      <article key={`${entry.pack.id}:${entry.skill.slug}`}>
                        <button
                          type="button"
                          className={styles.card}
                          aria-label={entry.skill.name || entry.skill.slug}
                          onClick={() => void openDetail(entry)}
                        >
                          <span className={styles.icon}>
                            {entry.skill.icon_url ? (
                              <img src={entry.skill.icon_url} alt="" />
                            ) : (
                              <FileCode2 size={24} aria-hidden />
                            )}
                          </span>
                          <span className={styles.cardBody}>
                            <span className={styles.name}>
                              {entry.skill.name || entry.skill.slug}
                            </span>
                            <span
                              className={styles.description}
                              title={entry.skill.description}
                            >
                              {entry.skill.description ||
                                t("skills.noDescription")}
                            </span>
                          </span>
                          {mounted.includes(entry.pack.id) && (
                            <Check
                              size={16}
                              className={styles.installed}
                              aria-label={t("skills.installed")}
                            />
                          )}
                        </button>
                      </article>
                    ))}
                  </div>
                ) : (
                  <Empty
                    className={styles.empty}
                    description={t("capabilityCenter.catalogEmpty")}
                  />
                )}
              </>
            ) : active === "builtin" ? (
              <SystemSkills key={`builtin-${refresh}`} agentId={agentId} />
            ) : active ? (
              <SkillHubTab
                target={
                  agentId ? { type: "agent", agentId } : { type: "browse" }
                }
                discovery
                discoveryControls={{
                  ranking: active === "market" ? "recommended" : active,
                  query,
                  hideInstalled,
                  refresh,
                }}
              />
            ) : (
              <Empty description={t("common.noPermission")} />
            )}
          </div>
        </>
      )}
      <Modal
        title={selected?.skill.name}
        open={!!selected}
        onCancel={closeDetail}
        footer={
          selected ? (
            <Button
              type="primary"
              loading={mounting}
              disabled={
                !canMount ||
                loading ||
                detailLoading ||
                !detail ||
                mounted.includes(selected.pack.id)
              }
              onClick={() => void mountPackage()}
            >
              {t(
                mounted.includes(selected.pack.id)
                  ? "skills.installed"
                  : "skills.mountPackage",
              )}
            </Button>
          ) : null
        }
      >
        {selected && (
          <p>
            {t("capabilityCenter.catalogPackage", {
              name: selected.pack.name,
              count: selected.pack.skills.length,
            })}
          </p>
        )}
        {!canMount && (
          <Alert
            type="info"
            message={t(
              localAgent
                ? "skills.skillPackagesUnsupportedHint"
                : "skills.noAgentSelected",
            )}
          />
        )}
        {detailError && <Alert type="error" message={detailError} />}
        {detailLoading ? (
          <Spin />
        ) : (
          detail && <Markdown content={detail.body || detail.raw} />
        )}
      </Modal>
      {canPackages && (
        <CatalogImport
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={onImported}
        />
      )}
    </div>
  );
}
