import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Alert, Button, Input, Modal, Spin } from "antd";
import { ArrowRight, Search, UserRound, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  publishedExpertsApi,
  type PublishedExpert,
} from "../../../api/modules/publishedExperts";
import {
  sharedCategoriesApi,
  type SharedCategory,
} from "../../../api/modules/sharedCategories";
import {
  expertMarketApi,
  type MarketExpert,
} from "../../../api/modules/expertMarket";
import { useAgent, type OctopAgent } from "../../../context/AgentContext";
import { pickLocale } from "../../../utils/localizedText";
import { apiErrorMessage } from "../../../utils/apiError";
import Markdown from "../../../components/Markdown/LazyMarkdown";
import { CapabilityHeaderActions } from "../../CapabilityCenter/HeaderActions";
import { ExpertIcon } from "./iconForName";
import type { CreateFromTemplateSource } from "./CreateFromExpertDrawer";
import {
  discoveryExpert,
  filterDiscoveryExperts,
  matchesInstalledSource,
  orderMediaExperts,
  type DiscoveryExpert,
  type DiscoverySort,
} from "./expertDiscovery";
import styles from "./discovery.module.less";

interface Props {
  publishedExperts: PublishedExpert[];
  canManageShared?: boolean;
  agents: OctopAgent[];
  loading: boolean;
  lang: "zh" | "en";
  onManage: () => void;
  onCreate: (source: CreateFromTemplateSource, prompt?: string) => void;
  teamsContent: ReactNode;
  showTeams: boolean;
  onSectionChange: (teams: boolean) => void;
}

export default function WorkBuddyExpertCenter({
  publishedExperts,
  canManageShared = false,
  agents,
  loading,
  lang,
  onManage,
  onCreate,
  teamsContent,
  showTeams,
  onSectionChange,
}: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setActiveAgent } = useAgent();
  const [market, setMarket] = useState<MarketExpert[]>([]);
  const [configuredCategories, setConfiguredCategories] = useState<
    SharedCategory[]
  >([]);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketError, setMarketError] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [catalogSection, setSection] = useState<
    "expert" | "media" | `shared:${string}`
  >("media");
  const section = showTeams ? "team" : catalogSection;
  const [sort, setSort] = useState<DiscoverySort>("reco");
  const [selected, setSelected] = useState<DiscoveryExpert | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [detailBody, setDetailBody] = useState("");
  const generation = useRef(0);

  const loadMarket = useCallback(async () => {
    setMarketLoading(true);
    try {
      const response = await expertMarketApi.list("");
      setMarket(response.items);
      setMarketError("");
    } catch (error) {
      setMarketError(
        apiErrorMessage(error, t("experts.marketDetailLoadFailed"), t),
      );
    } finally {
      setMarketLoading(false);
    }
  }, [t]);
  useEffect(() => {
    if (section === "expert") void loadMarket();
  }, [section, loadMarket]);

  useEffect(() => {
    let cancelled = false;
    sharedCategoriesApi
      .list("experts")
      .then((rows) => {
        if (!cancelled) {
          setConfiguredCategories(rows);
          const roots = rows.filter((entry) => entry.parent_id === null);
          setSection((current) => {
            if (current === "expert") return current;
            const key = current === "media" ? "media" : current.slice(7);
            if (roots.some((entry) => entry.category_key === key))
              return current;
            const first = roots[0]?.category_key;
            return first
              ? first === "media"
                ? "media"
                : `shared:${first}`
              : "expert";
          });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () => () => {
      generation.current += 1;
    },
    [],
  );

  const sharedPrimaries = configuredCategories.filter(
    (entry) => entry.parent_id === null,
  );
  const primary = section.startsWith("shared:") ? section.slice(7) : "media";
  const selectedRoot =
    section === "expert" || section === "team"
      ? undefined
      : configuredCategories.find(
          (entry) => entry.parent_id === null && entry.category_key === primary,
        );
  // Only explicitly published snapshots appear in shared categories.
  const entries = useMemo(() => {
    const items = [
      ...(section === "expert"
        ? [
            ...market.map((expert) =>
              discoveryExpert({ kind: "market", expert }, agents, lang),
            ),
          ]
        : []),
      ...(section !== "expert" && section !== "team"
        ? publishedExperts.filter(
            (expert) =>
              expert.published !== false &&
              (expert.primary_category ?? "media") === primary,
          )
        : []
      ).map((expert) =>
        discoveryExpert({ kind: "published", expert }, agents, lang),
      ),
    ];
    return section === "expert" ? items : orderMediaExperts(items);
  }, [publishedExperts, market, agents, lang, section, primary]);
  const categories =
    section === "expert"
      ? Array.from(
          new Set(entries.map((entry) => entry.category).filter(Boolean)),
        )
      : configuredCategories
          .filter((entry) => entry.parent_id === selectedRoot?.category_id)
          .map((entry) => entry.category_key);
  const visible = useMemo(
    () => filterDiscoveryExperts(entries, query, category, sort),
    [entries, query, category, sort],
  );
  const categoryLabel = (value: string) => {
    if (!value) return t("experts.sceneAll");
    if (section !== "expert") {
      return (
        configuredCategories.find(
          (entry) =>
            entry.parent_id === selectedRoot?.category_id &&
            entry.category_key === value,
        )?.name ?? value
      );
    }
    return t(`experts.scenes.${value}`, { defaultValue: value });
  };
  const openDetail = async (entry: DiscoveryExpert) => {
    const current = ++generation.current;
    setSelected(entry);
    setDetailError("");
    setDetailBody("");
    setDetailLoading(true);
    try {
      if (entry.source.kind === "market") {
        const expert = await expertMarketApi.get(entry.source.expert.slug);
        if (generation.current === current)
          setSelected(
            discoveryExpert({ kind: "market", expert }, agents, lang),
          );
        return;
      }
      const detail = await publishedExpertsApi.get(entry.source.expert.id);
      if (generation.current === current) {
        setDetailBody(
          detail.file_contents?.find((file) => file.name === "SOUL.md")
            ?.content ?? "",
        );
        const source = {
          kind: "published" as const,
          expert: { ...entry.source.expert, ...detail },
        };
        setSelected(discoveryExpert(source, agents, lang));
      }
    } catch (error) {
      if (generation.current === current)
        setDetailError(
          apiErrorMessage(error, t("experts.marketDetailLoadFailed"), t),
        );
    } finally {
      if (generation.current === current) setDetailLoading(false);
    }
  };
  const closeDetail = () => {
    generation.current += 1;
    setSelected(null);
    setDetailLoading(false);
  };
  const summon = (entry: DiscoveryExpert, prompt?: string) => {
    const source = entry.source;
    const installed = agents.find((agent) =>
      matchesInstalledSource(agent, source),
    );
    closeDetail();
    if (installed) {
      setActiveAgent(installed.agent_id);
      navigate(`/chat/${installed.agent_id}`, {
        state: { newChat: true, prefillInput: prompt ?? "" },
      });
    } else onCreate(source, prompt);
  };
  const detailSource = selected?.source;
  const detailContent =
    detailSource?.kind === "market"
      ? pickLocale(detailSource.expert.content, lang)
      : detailBody;
  const quickPrompts = detailSource?.expert.quick_prompts ?? [];
  const examples =
    detailSource && "task_examples" in detailSource.expert
      ? detailSource.expert.task_examples?.[lang] ?? []
      : [];

  return (
    <div className={styles.workbuddyCenter}>
      <CapabilityHeaderActions resource="experts">
        <div className={styles.centerTopbar}>
          <Input
            aria-label={t("experts.searchPlaceholder")}
            placeholder={t("experts.searchPlaceholder")}
            prefix={<Search size={16} />}
            allowClear
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {canManageShared && (
            <Button onClick={() => navigate("/admin/shared-experts")}>
              {t("sharedExperts.title")}
            </Button>
          )}
          <Button icon={<UserRound size={16} />} onClick={onManage}>
            {t("experts.myExperts")}
          </Button>
        </div>
      </CapabilityHeaderActions>
      <div className={styles.centerScroll}>
        {!query.trim() &&
          section !== "team" &&
          (selectedRoot || entries.length > 0) && (
            <section
              className={styles.featuredScenes}
              aria-label={t("experts.workbuddy.featuredScenes")}
            >
              {categories.map((value, index) => (
                <article
                  key={value}
                  className={styles.featuredScene}
                  style={
                    {
                      "--scene-hue": `${index * 47 + 175}`,
                    } as React.CSSProperties
                  }
                >
                  <div className={styles.featuredSceneCover}>
                    <button type="button" onClick={() => setCategory(value)}>
                      {categoryLabel(value)}
                    </button>
                    <Users aria-hidden size={56} />
                  </div>
                  <div className={styles.featuredSceneExperts}>
                    {!entries.some((entry) => entry.category === value) && (
                      <p className={styles.sceneEmpty}>
                        {t("experts.workbuddy.sceneEmpty")}
                      </p>
                    )}
                    {entries
                      .filter((entry) => entry.category === value)
                      .slice(0, 3)
                      .map((entry) => (
                        <button
                          type="button"
                          key={entry.key}
                          onClick={() => void openDetail(entry)}
                        >
                          {entry.name}
                          <ArrowRight size={14} />
                        </button>
                      ))}
                  </div>
                </article>
              ))}
            </section>
          )}
        <div className={styles.centerListHeader}>
          <div
            role="tablist"
            aria-label={t("experts.workbuddy.expertType")}
            className={styles.centerListTabs}
          >
            <button
              type="button"
              role="tab"
              aria-selected={section === "expert"}
              onClick={() => {
                setSection("expert");
                onSectionChange(false);
                setCategory("");
              }}
            >
              {t("experts.workbuddy.experts")}
            </button>
            {sharedPrimaries.map((entry) => (
              <button
                key={entry.category_id}
                type="button"
                role="tab"
                aria-selected={
                  section ===
                  (entry.category_key === "media"
                    ? "media"
                    : `shared:${entry.category_key}`)
                }
                onClick={() => {
                  setSection(
                    entry.category_key === "media"
                      ? "media"
                      : `shared:${entry.category_key}`,
                  );
                  onSectionChange(false);
                  setCategory("");
                }}
              >
                {entry.name}
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={section === "team"}
              onClick={() => onSectionChange(true)}
            >
              {t("experts.workbuddy.teams")}
            </button>
          </div>
          {section !== "team" && (
            <div
              className={styles.centerSort}
              role="group"
              aria-label={t("experts.workbuddy.sort")}
            >
              {(["reco", "popular", "newest"] as const).map((value) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={sort === value}
                  title={
                    value === "popular"
                      ? t("experts.workbuddy.popularityHint")
                      : value === "newest"
                      ? t("experts.workbuddy.newestHint")
                      : undefined
                  }
                  onClick={() => setSort(value)}
                >
                  {t(`experts.workbuddy.sort_${value}`)}
                </button>
              ))}
            </div>
          )}
        </div>
        {section === "team" ? (
          teamsContent
        ) : (
          <>
            <div
              className={styles.centerCategories}
              role="group"
              aria-label={t("experts.workbuddy.categories")}
            >
              {["", ...categories].map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={category === value}
                  onClick={() => setCategory(value)}
                >
                  {categoryLabel(value)}
                </button>
              ))}
            </div>
            {section === "expert" && marketError && (
              <Alert
                type="warning"
                showIcon
                message={t("experts.workbuddy.marketUnavailable")}
                description={marketError}
                action={
                  <Button
                    size="small"
                    loading={marketLoading}
                    onClick={() => void loadMarket()}
                  >
                    {t("common.retry")}
                  </Button>
                }
              />
            )}
            {(loading || (section === "expert" && marketLoading)) &&
            entries.length === 0 ? (
              <div className={styles.loadingState}>
                <Spin />
              </div>
            ) : visible.length === 0 ? (
              <div className={styles.searchEmpty}>
                {section === "media" && entries.length === 0
                  ? t("experts.workbuddy.mediaEmpty")
                  : t("experts.searchEmpty")}
              </div>
            ) : (
              <div className={styles.discoveryGrid}>
                {visible.map((entry) => (
                  <article key={entry.key} className={styles.discoveryCard}>
                    <button
                      type="button"
                      className={styles.discoveryCardMain}
                      onClick={() => void openDetail(entry)}
                    >
                      <div className={styles.discoveryCardHead}>
                        <span className={styles.discoveryAvatar}>
                          <ExpertIcon
                            iconUrl={entry.source.expert.icon_url}
                            iconName={entry.source.expert.icon_name}
                            size={36}
                          />
                        </span>
                        <span className={styles.discoveryCardIdentity}>
                          <span className={styles.discoveryName}>
                            {entry.name}
                          </span>
                          <span className={styles.discoveryTags}>
                            {entry.category && (
                              <span>{categoryLabel(entry.category)}</span>
                            )}
                            {entry.installedCount > 0 && (
                              <span>{t("experts.installedBadge")}</span>
                            )}
                          </span>
                        </span>
                      </div>
                      <span className={styles.discoveryDescription}>
                        {entry.description ||
                          t("experts.workbuddy.noDescription")}
                      </span>
                    </button>
                    <div className={styles.discoveryMetadata}>
                      {entry.installedCount > 0
                        ? t("experts.workbuddy.createdCopies", {
                            count: entry.installedCount,
                          })
                        : entry.category && categoryLabel(entry.category)}
                    </div>
                    <button
                      type="button"
                      className={styles.discoverySummon}
                      onClick={() => summon(entry)}
                    >
                      {t("experts.workbuddy.summon")}
                    </button>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      <Modal
        open={!!selected}
        onCancel={closeDetail}
        width={800}
        centered
        title={selected?.name}
        footer={
          <Button
            type="primary"
            disabled={detailLoading}
            onClick={() => selected && summon(selected)}
          >
            {t("experts.workbuddy.summonNow")}
          </Button>
        }
        className={styles.expertDetailModal}
      >
        {selected && (
          <Spin spinning={detailLoading}>
            <div className={styles.expertDetailHeader}>
              <span className={styles.expertDetailAvatar}>
                <ExpertIcon
                  iconUrl={selected.source.expert.icon_url}
                  iconName={selected.source.expert.icon_name}
                  size={48}
                />
              </span>
              <div>
                <h2>{selected.name}</h2>
                <p>{selected.description}</p>
              </div>
            </div>
            {selected.category && (
              <div className={styles.discoveryTags}>
                <span>{categoryLabel(selected.category)}</span>
              </div>
            )}
            {detailError && (
              <Alert type="warning" showIcon message={detailError} />
            )}
            {quickPrompts.length > 0 && (
              <section className={styles.expertDetailSection}>
                <h3>{t("experts.workbuddy.quickPrompts")}</h3>
                <div className={styles.expertDetailPrompts}>
                  {quickPrompts.map((prompt, index) => (
                    <button
                      type="button"
                      key={index}
                      onClick={() =>
                        summon(selected, pickLocale(prompt.prompt, lang))
                      }
                    >
                      {pickLocale(prompt.title, lang) ||
                        pickLocale(prompt.prompt, lang)}
                    </button>
                  ))}
                </div>
              </section>
            )}
            {examples.length > 0 && (
              <section className={styles.expertDetailSection}>
                <h3>{t("experts.workbuddy.useCases")}</h3>
                <ul>
                  {examples.map((example) => (
                    <li key={example}>{example}</li>
                  ))}
                </ul>
              </section>
            )}
            {detailContent && (
              <section className={styles.expertDetailSection}>
                <h3>{t("experts.workbuddy.abilities")}</h3>
                <Markdown content={detailContent} />
              </section>
            )}
            <section className={styles.expertDetailSection}>
              <h3>{t("experts.workbuddy.more")}</h3>
              <p>ID: {selected.source.expert.id}</p>
            </section>
          </Spin>
        )}
      </Modal>
    </div>
  );
}
