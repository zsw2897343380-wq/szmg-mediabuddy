import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ChatStarters } from "@/hooks/useChatStarters";
import WelcomeQuickCards from "./WelcomeQuickCards";
import styles from "../index.module.less";
import StarterIcon from "@/components/StarterIcon";

export interface WelcomeQuickCard {
  title: string;
  description: string;
  prompt: string;
  color: string;
  icon_name?: string | null;
  icon_url?: string | null;
  expertName?: string;
}
export default function WelcomeScreen({
  agentName,
  welcomeSuffix,
  isTeam = false,
  starters,
}: {
  agentName?: string | null;
  welcomeSuffix?: string | null;
  isTeam?: boolean;
  starters: ChatStarters;
}) {
  const { t } = useTranslation();
  const { config, mode, selectMode, label, error, reload } = starters;
  return (
    <div className={styles.welcome}>
      <div className={styles.welcomeInner}>
        <div className={styles.welcomeHeading}>
          <h1 className={styles.welcomeTitle}>
            {isTeam
              ? t("chatWelcome.teamHeading", {
                  name: agentName?.trim() || t("chatWelcome.teamNameFallback"),
                })
              : config
              ? label(config.title, config.title_en)
              : t("chatWelcome.greeting")}
          </h1>
          <p className={styles.welcomeSubtitle}>
            {isTeam
              ? welcomeSuffix ?? t("chatWelcome.descriptionWithTeamSuffix")
              : config
              ? label(config.subtitle, config.subtitle_en)
              : t("chatWelcome.description")}
          </p>
        </div>
        {error && (
          <div role="alert">
            {error}{" "}
            <button type="button" onClick={reload}>
              {t("common.retry")}
            </button>
          </div>
        )}
        <div
          className={styles.welcomeModes}
          role="group"
          aria-label={t("chatWelcome.scenes.label")}
        >
          {config?.modes.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={mode?.id === item.id}
              onClick={() => selectMode(item.id)}
            >
              <span aria-hidden="true">{item.icon}</span>
              {label(item.name, item.name_en)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
export function WelcomeComposerHeader({
  starters,
}: {
  starters: ChatStarters;
}) {
  const { t } = useTranslation();
  const { displayMode, capsule, selectCapsule, label } = starters;
  if (!displayMode) return null;
  return (
    <div className={styles.welcomeComposerHeader}>
      <div className={styles.welcomeCategoryStrip}>
        <div
          className={styles.welcomeCategories}
          role="group"
          aria-label={t("chatWelcome.categories.label")}
        >
          {displayMode.capsules.map((item) => (
            <button
              type="button"
              key={item.id}
              aria-pressed={capsule?.id === item.id}
              onClick={() =>
                selectCapsule(capsule?.id === item.id ? "" : item.id)
              }
            >
              <StarterIcon {...item} /> {label(item.name, item.name_en)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
export function WelcomeSuggestions({
  quickCards,
  onPromptClick,
  starters,
}: {
  quickCards: WelcomeQuickCard[];
  onPromptClick: (text: string, options?: { prefill?: boolean }) => void;
  starters: ChatStarters;
}) {
  const [expanded, setExpanded] = useState(false);
  const { capsule, label } = starters;
  const cards = capsule
    ? capsule.templates.map((item) => ({
        title: label(item.title, item.title_en),
        description: label(item.prompt, item.prompt_en),
        prompt: label(item.prompt, item.prompt_en),
        color: "#888888",
      }))
    : quickCards;
  return (
    <div className={styles.welcomeSuggestions}>
      <WelcomeQuickCards
        cards={expanded ? cards : cards.slice(0, 4)}
        showToggle={cards.length > 4}
        expanded={expanded}
        onToggle={() => setExpanded((v) => !v)}
        onPromptClick={(text) => onPromptClick(text, { prefill: true })}
      />
    </div>
  );
}
