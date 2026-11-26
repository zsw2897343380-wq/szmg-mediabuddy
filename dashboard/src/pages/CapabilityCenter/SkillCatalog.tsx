import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Checkbox, Empty, Input, Modal, Spin } from "antd";
import { Check, Plus, RefreshCw, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { message } from "@/utils/antdMessage";
import {
  sharedSkillsApi,
  type SharedSkill,
  type SharedSkillDetail,
} from "../../api/modules/sharedSkills";
import {
  sharedCategoriesApi,
  type SharedCategory,
} from "../../api/modules/sharedCategories";
import { useAgent } from "../../context/AgentContext";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { userCan } from "../../utils/permissions";
import { apiErrorMessage } from "../../utils/apiError";
import Markdown from "../../components/Markdown/LazyMarkdown";
import SharedSkillIcon from "../../components/SharedSkillIcon";
import SkillsTabs from "../Agent/Skills/components/SkillsTabs";
import InstalledSkillsTab from "../Agent/Skills/components/InstalledSkillsTab";
import { useSkills } from "../Agent/Skills/useSkills";
import SkillHubTab from "../Agent/Skills/components/SkillHubTab";
import { CapabilityHeaderActions } from "./HeaderActions";
import { SkillImportModal } from "../Agent/Skills/components/SkillImportModal";
import styles from "./SkillCatalog.module.less";

type Section =
  | `shared:${string}`
  | "market"
  | "trending"
  | "hot"
  | "newest"
  | "builtin";
type Entry = SharedSkill;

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
  const canManage = userCan(user, "shared_skills_manage");
  const canCatalog = !!user;
  const canMarket = userCan(user, "skill_market");
  const canBuiltin = userCan(user, "skill_builtin");
  const agent = agents.find((item) => item.agent_id === agentId);
  const localAgent = agentId && !agentId.startsWith("bridge:") ? agentId : null;
  const canInstall =
    !!localAgent &&
    !!agent &&
    !!user &&
    (agent.is_owner ?? agent.user_id === user?.id);
  const [section, setSection] = useState<Section>(
    canCatalog ? "shared:" : canMarket ? "market" : "builtin",
  );
  const personalImport = useSkills(canInstall ? localAgent : null, {
    enabled: false,
  });
  const canImport = canInstall && userCan(user, "skills");
  const [personal, setPersonal] = useState(false);
  const [entries, setEntries] = useState<SharedSkill[]>([]);
  const [configuredCategories, setConfiguredCategories] = useState<
    SharedCategory[]
  >([]);
  const [installation, setInstallation] = useState<{
    agentId: string | null;
    slugs: string[];
  }>({ agentId: null, slugs: [] });
  const [installStatusError, setInstallStatusError] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const selectedRoot = configuredCategories.find(
    (entry) =>
      entry.parent_id === null && `shared:${entry.category_key}` === section,
  );
  const categories = configuredCategories.filter(
    (entry) => entry.parent_id === selectedRoot?.category_id,
  );
  const [query, setQuery] = useState("");
  const [hideInstalled, setHideInstalled] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState<Entry | null>(null);
  const [detail, setDetail] = useState<SharedSkillDetail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const detailGeneration = useRef(0);
  const installationGeneration = useRef(0);
  const installed =
    installation.agentId === localAgent ? installation.slugs : [];
  const installStatusReady =
    !!localAgent && installation.agentId === localAgent;

  useEffect(() => {
    if (!canCatalog) {
      setEntries([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    Promise.all([sharedSkillsApi.catalog(), sharedCategoriesApi.list("skills")])
      .then(([catalog, configured]) => {
        if (!cancelled) {
          setEntries(catalog);
          setConfiguredCategories(configured);
          const roots = configured.filter((entry) => entry.parent_id === null);
          setSection((current) =>
            current.startsWith("shared:") &&
            !roots.some((entry) => `shared:${entry.category_key}` === current)
              ? roots.length
                ? `shared:${roots[0].category_key}`
                : "shared:"
              : current,
          );
          setCategory((value) =>
            value === null || catalog.some((skill) => skill.category === value)
              ? value
              : null,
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
  }, [canCatalog, refresh, t]);

  useEffect(() => {
    const generation = ++installationGeneration.current;
    setInstallation({ agentId: null, slugs: [] });
    setInstallStatusError("");
    if (canCatalog && canInstall && localAgent) {
      sharedSkillsApi
        .listAgentSkills(localAgent)
        .then((rows) => {
          if (generation === installationGeneration.current)
            setInstallation({
              agentId: localAgent,
              // Mounted packages are available at runtime, not personal installs.
              slugs: rows
                .filter((row) => !row.kind || row.kind === "workspace")
                .map((row) => row.slug ?? row.name),
            });
        })
        .catch((err) => {
          if (generation === installationGeneration.current)
            setInstallStatusError(
              apiErrorMessage(err, t("skills.loadFailed"), t),
            );
        });
    }
    return () => {
      installationGeneration.current += 1;
    };
  }, [canCatalog, canInstall, localAgent, refresh, t]);

  useEffect(
    () => () => {
      detailGeneration.current += 1;
    },
    [],
  );
  const needle = query.trim().toLocaleLowerCase();
  const visible = entries.filter(
    (skill) =>
      `shared:${skill.primary_category}` === section &&
      (category === null || skill.category === category) &&
      (!hideInstalled || !installed.includes(skill.slug)) &&
      (!needle ||
        [skill.name, skill.slug, skill.description].some((text) =>
          text.toLocaleLowerCase().includes(needle),
        )),
  );
  const tabs: { key: Section; label: string; allowed: boolean }[] = [
    ...configuredCategories
      .filter((entry) => entry.parent_id === null)
      .map((entry) => ({
        key: `shared:${entry.category_key}` as const,
        label: entry.name,
        allowed: canCatalog,
      })),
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
  const active =
    (canCatalog && section === "shared:") ||
    tabs.some((tab) => tab.key === section && tab.allowed)
      ? section
      : tabs.find((tab) => tab.allowed)?.key;
  const openDetail = async (entry: Entry) => {
    const generation = ++detailGeneration.current;
    setSelected(entry);
    setDetail(null);
    setDetailError("");
    setDetailLoading(true);
    try {
      const result = await sharedSkillsApi.getSkill(entry.slug);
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
  const installSkill = async () => {
    if (
      !selected ||
      !localAgent ||
      !canInstall ||
      !installStatusReady ||
      installed.includes(selected.slug) ||
      installing
    )
      return;
    const targetAgent = localAgent;
    const entry = selected;
    const generation = installationGeneration.current;
    const detailVersion = detailGeneration.current;
    setInstalling(true);
    setDetailError("");
    try {
      await sharedSkillsApi.install(targetAgent, entry.slug);
      if (generation === installationGeneration.current) {
        setInstallation((current) => ({
          agentId: targetAgent,
          slugs: [...new Set([...current.slugs, entry.slug])],
        }));
        message.success(t("skills.installSuccess"));
      }
    } catch (err) {
      if (
        generation === installationGeneration.current &&
        detailVersion === detailGeneration.current
      )
        setDetailError(apiErrorMessage(err, t("skills.installFailed"), t));
    } finally {
      setInstalling(false);
    }
  };
  const onImported = useCallback(() => {
    setRefresh((value) => value + 1);
    setPersonal(true);
  }, []);

  return (
    <div className={styles.page}>
      <CapabilityHeaderActions resource="skills">
        <div className={styles.toolbar}>
          <Button onClick={() => setPersonal(!personal)}>
            {t(personal ? "sharedSkills.catalog" : "capabilityCenter.mySkills")}
          </Button>
          {canManage && (
            <Button onClick={() => navigate("/admin/shared-skills")}>
              {t("sharedSkills.title")}
            </Button>
          )}
          {canImport && (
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
                    setCategory(null);
                  }}
                >
                  {tab.key.startsWith("shared:") ? tab.label : t(tab.label)}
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
            {active?.startsWith("shared:") ? (
              <>
                <p>{t("capabilityCenter.companyCatalogHint")}</p>
                {installStatusError && (
                  <Alert type="warning" showIcon message={installStatusError} />
                )}
                <div
                  className={styles.categories}
                  aria-label={t("capabilityCenter.skillCategories")}
                >
                  <button
                    type="button"
                    aria-pressed={category === null}
                    onClick={() => setCategory(null)}
                  >
                    {t("experts.sceneAll")}
                  </button>
                  {categories.map((entry) => (
                    <button
                      type="button"
                      key={entry.category_id}
                      aria-pressed={category === entry.category_key}
                      onClick={() => setCategory(entry.category_key)}
                    >
                      {entry.name}
                    </button>
                  ))}
                  {entries.some(
                    (skill) =>
                      `shared:${skill.primary_category}` === active &&
                      !skill.category,
                  ) && (
                    <button
                      type="button"
                      aria-pressed={category === ""}
                      onClick={() => setCategory("")}
                    >
                      {t("capabilityCenter.uncategorized")}
                    </button>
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
                      <article key={entry.slug}>
                        <button
                          type="button"
                          className={styles.card}
                          aria-label={entry.name || entry.slug}
                          onClick={() => void openDetail(entry)}
                        >
                          <span className={styles.icon}>
                            <SharedSkillIcon url={entry.icon_url} />
                          </span>
                          <span className={styles.cardBody}>
                            <span className={styles.name}>
                              {entry.name || entry.slug}
                            </span>
                            <span
                              className={styles.description}
                              title={entry.description}
                            >
                              {entry.description || t("skills.noDescription")}
                            </span>
                          </span>
                          {installed.includes(entry.slug) && (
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
                  ranking:
                    active === "trending" ||
                    active === "hot" ||
                    active === "newest"
                      ? active
                      : "recommended",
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
        title={selected?.name}
        centered
        width={760}
        styles={{ body: { maxHeight: "65vh", overflowY: "auto" } }}
        open={!!selected}
        onCancel={closeDetail}
        footer={
          selected ? (
            <Button
              type="primary"
              loading={installing}
              disabled={
                !canInstall ||
                !installStatusReady ||
                loading ||
                detailLoading ||
                !detail ||
                installed.includes(selected.slug)
              }
              onClick={() => void installSkill()}
            >
              {t(
                installed.includes(selected.slug)
                  ? "skills.installed"
                  : "skills.install",
              )}
            </Button>
          ) : null
        }
      >
        {selected?.category && <p>{selected.category}</p>}
        {!canInstall ? (
          <Alert
            type="info"
            message={t("capabilityCenter.chooseOwnExpert")}
            action={
              <Button onClick={() => navigate("/experts")}>
                {t("capabilityCenter.manageExperts")}
              </Button>
            }
          />
        ) : (
          <p>{t("capabilityCenter.installTarget", { name: agent?.name })}</p>
        )}
        {installStatusError && (
          <Alert type="warning" message={installStatusError} />
        )}
        {detailError && <Alert type="error" message={detailError} />}
        {detailLoading ? (
          <Spin />
        ) : (
          detail && <Markdown content={detail.body || detail.raw} />
        )}
      </Modal>
      {canImport && (
        <SkillImportModal
          open={importOpen}
          importing={personalImport.importing}
          onClose={() => setImportOpen(false)}
          onImportUrl={async (url, options) => {
            const result = await personalImport.importFromUrl(url, options);
            if (result) onImported();
            return result;
          }}
          onImportZip={async (skills, options) => {
            const result = await personalImport.importFromZip(skills, options);
            if (result && result.imported) onImported();
            return result;
          }}
        />
      )}
    </div>
  );
}
