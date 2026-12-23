import { useEffect, useState } from "react";
import { Alert, Button, Empty, Input, Spin, Typography } from "antd";
import { useTranslation } from "react-i18next";
import { Bot, Search, Sparkles } from "lucide-react";
import {
  publishedExpertsApi,
  type PublishedExpert,
} from "../../api/modules/publishedExperts";
import {
  sharedSkillsApi,
  type SharedSkill,
} from "../../api/modules/sharedSkills";
import { sharedCategoriesApi } from "../../api/modules/sharedCategories";
import { apiErrorMessage } from "../../utils/apiError";
import type { MenuSurface } from "../../api/modules/clientMenus";
import { CapabilityLayout } from "../CapabilityCenter";
import { CapabilityHeaderActions } from "../CapabilityCenter/HeaderActions";
import {
  OctopCard,
  OctopCardHeader,
  OctopCardIcon,
  OctopCardTitleBlock,
  OctopCardFooter,
  OctopCardFooterStart,
  OctopCardFooterRight,
  OctopCardGrid,
  OctopCardChip,
} from "../../components/OctopCard";
import ResourceDrawer from "../CapabilityCenter/ResourceDrawer";
import { ExpertIcon } from "../Experts/components/iconForName";
import { pickLocale } from "../../utils/localizedText";
import { skillDescription } from "../../utils/markdown";
import Markdown from "../../components/Markdown/LazyMarkdown";
import styles from "./index.module.less";

export type CatalogItem =
  | PublishedExpert
  | (Pick<
      SharedSkill,
      "slug" | "name" | "description" | "primary_category" | "category"
    > & { workspace?: boolean; icon_url?: string });

export default function SharedCatalog({
  kind,
  surface,
  agentId,
  busy,
  onUse,
}: {
  surface: MenuSurface;
  agentId: string | null;
  kind: "experts" | "skills";
  busy: boolean;
  onUse: (item: CatalogItem) => void;
}) {
  const { t } = useTranslation();
  const failed = t("embedded.failed");
  const currentSkills = t("embedded.currentSkills");
  const [selected, setSelected] = useState<CatalogItem>();
  const [rows, setRows] = useState<CatalogItem[]>();
  const [error, setError] = useState("");
  const [revision, retry] = useState(0);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  useEffect(() => {
    let active = true;
    setError("");
    const load =
      kind === "experts"
        ? publishedExpertsApi.list()
        : sharedSkillsApi.catalog();
    const installed =
      kind === "skills" && agentId
        ? sharedSkillsApi.listAgentSkills(agentId).catch(() => [])
        : Promise.resolve([]);
    void Promise.all([
      load,
      sharedCategoriesApi.list(kind).catch(() => []),
      installed,
    ])
      .then(([items, labels, skills]) => {
        if (!active) return;
        const names = new Map(
          labels.map((row) => [row.category_key, row.name]),
        );
        const entries: CatalogItem[] = items
          .filter((item) => item.published !== false)
          .map((item) => ({
            ...item,
            primary_category:
              names.get(item.primary_category ?? "") ??
              item.primary_category ??
              "",
            category: names.get(item.category ?? "") ?? item.category ?? "",
          }));
        for (const skill of skills) {
          const slug = skill.slug ?? skill.name;
          if (
            skill.kind !== "workspace" ||
            !skill.enabled ||
            entries.some((item) => item.slug === slug)
          )
            continue;
          entries.push({
            slug,
            workspace: true,
            name: skill.name,
            description: skill.description ?? "",
            primary_category: currentSkills,
            category: "",
          });
        }
        setRows(entries);
      })
      .catch((err) => {
        if (active) setError(apiErrorMessage(err, failed, t));
      });
    return () => {
      active = false;
    };
  }, [kind, agentId, revision, currentSkills, failed]);
  const categories = [
    ...new Set(rows?.map((r) => r.primary_category).filter(Boolean)),
  ];
  const visible = rows?.filter(
    (item) =>
      (!category || item.primary_category === category) &&
      [item.name, item.description, item.category, item.primary_category]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );

  return (
    <CapabilityLayout shared active={kind} surface={surface}>
      <CapabilityHeaderActions resource={kind}>
        <Input
          prefix={<Search size={16} aria-hidden />}
          type="search"
          allowClear
          placeholder={t("embedded.searchCatalog")}
          aria-label={t("embedded.searchCatalog")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </CapabilityHeaderActions>
      <div className={styles.catalog}>
        {categories.length > 0 && (
          <div className={styles.categories}>
            {["", ...categories].map((cat) => (
              <button
                type="button"
                key={cat}
                aria-pressed={category === cat}
                onClick={() => setCategory(cat ?? "")}
              >
                {cat || t("embedded.all")}
              </button>
            ))}
          </div>
        )}
        {error ? (
          <div role="alert">
            {error}{" "}
            <Button onClick={() => retry((n) => n + 1)}>
              {t("common.retry")}
            </Button>
          </div>
        ) : !visible ? (
          <Spin />
        ) : !visible.length ? (
          <Empty
            description={rows?.length ? undefined : t("embedded.emptyCatalog")}
          />
        ) : (
          <OctopCardGrid>
            {visible.map((item) => (
              <OctopCard
                role="article"
                clickable
                aria-label={t("embedded.viewDetails") + " · " + item.name}
                onClick={() => setSelected(item)}
                key={"id" in item ? item.id : item.slug}
              >
                <OctopCardHeader centered>
                  <OctopCardIcon className={styles.resourceIcon}>
                    <ResourceIcon item={item} />
                  </OctopCardIcon>
                  <OctopCardTitleBlock>
                    <strong>{item.name}</strong>
                  </OctopCardTitleBlock>
                </OctopCardHeader>
                {item.description && <p>{item.description}</p>}
                <OctopCardFooter>
                  <OctopCardFooterStart>
                    {item.category && (
                      <OctopCardChip>{item.category}</OctopCardChip>
                    )}
                  </OctopCardFooterStart>
                  <OctopCardFooterRight>
                    <Button
                      type="primary"
                      disabled={busy}
                      onClick={(event) => {
                        event.stopPropagation();
                        onUse(item);
                      }}
                    >
                      <span>
                        {t("id" in item ? "embedded.summon" : "embedded.use")}
                      </span>
                    </Button>
                  </OctopCardFooterRight>
                </OctopCardFooter>
              </OctopCard>
            ))}
          </OctopCardGrid>
        )}
      </div>
      {selected && (
        <CatalogDetail
          item={selected}
          busy={busy}
          onClose={() => setSelected(undefined)}
          onUse={() => {
            setSelected(undefined);
            onUse(selected);
          }}
        />
      )}
    </CapabilityLayout>
  );
}

function ResourceIcon({ item }: { item: CatalogItem }) {
  if (item.icon_url || ("id" in item && item.icon_name))
    return (
      <ExpertIcon
        iconUrl={item.icon_url}
        iconName={"id" in item ? item.icon_name : null}
        size={item.icon_url ? 40 : 22}
      />
    );
  const Icon = "id" in item ? Bot : Sparkles;
  return <Icon size={22} aria-hidden />;
}

function CatalogDetail({
  item,
  busy,
  onClose,
  onUse,
}: {
  item: CatalogItem;
  busy: boolean;
  onClose: () => void;
  onUse: () => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n?.language?.startsWith("zh") ? "zh" : "en";
  const [expert, setExpert] =
    useState<Awaited<ReturnType<typeof publishedExpertsApi.get>>>();
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        if ("id" in item) {
          const detail = await publishedExpertsApi.get(item.id);
          if (active) setExpert(detail);
        } else if (!item.workspace) {
          const skill = await sharedSkillsApi.getSkill(item.slug);
          if (active) setBody(skill.body);
        }
      } catch {
        if (active) setFailed(true);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [item]);
  const welcome = pickLocale(expert?.welcome_message, locale);
  const prompts = expert?.quick_prompts
    ?.map((p) => pickLocale(p.title, locale) || pickLocale(p.prompt, locale))
    .filter(Boolean);
  const skills = expert?.file_contents?.flatMap((file) => {
    const name = file.name.match(/^skills\/([^/]+)\/SKILL\.md$/i)?.[1];
    return name ? [{ name, description: skillDescription(file.content) }] : [];
  });
  return (
    <ResourceDrawer
      onClose={onClose}
      name={item.name}
      icon={<ResourceIcon item={item} />}
      subtitle={[item.primary_category, item.category]
        .filter(Boolean)
        .join(" · ")}
      description={item.description}
      actions={
        <Button type="primary" disabled={busy} onClick={onUse}>
          <span>{t("id" in item ? "embedded.summon" : "embedded.use")}</span>
        </Button>
      }
    >
      {loading && <Spin />}
      {failed && <Alert type="warning" message={t("embedded.failed")} />}
      {welcome && welcome !== item.description && (
        <Typography.Paragraph style={{ whiteSpace: "pre-wrap" }}>
          {welcome}
        </Typography.Paragraph>
      )}
      {!!prompts?.length && (
        <>
          <Typography.Title level={5}>
            {t("embedded.examples")}
          </Typography.Title>
          <ul>
            {prompts.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </>
      )}
      {!!skills?.length && (
        <>
          <Typography.Title level={5}>
            {t("embedded.includedSkills")}
          </Typography.Title>
          {skills.map((skill) => (
            <div key={skill.name}>
              <Typography.Text strong>{skill.name}</Typography.Text>
              {skill.description && skill.description !== item.description && (
                <Typography.Paragraph>{skill.description}</Typography.Paragraph>
              )}
            </div>
          ))}
        </>
      )}
      {!skills?.length && "id" in item && !!item.skill_count && (
        <Typography.Paragraph>
          {t("embedded.includedSkills")} · {item.skill_count}
        </Typography.Paragraph>
      )}
      {!("id" in item) && (
        <>
          <Typography.Title level={5}>
            {t("embedded.instructions")}
          </Typography.Title>
          <Typography.Paragraph>
            {t("embedded.skillGuide", { command: "/" + item.slug })}
          </Typography.Paragraph>
          {body && <Markdown content={body} />}
        </>
      )}
    </ResourceDrawer>
  );
}
