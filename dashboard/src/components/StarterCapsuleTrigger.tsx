import { ArrowUpRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { StarterCapsule } from "../api/modules/chatStarters";
import StarterIcon from "./StarterIcon";

export default function StarterCapsuleTrigger({
  capsule,
  label,
  selected,
  onSelect,
  className,
  embedded = false,
}: {
  capsule: StarterCapsule;
  label: string;
  selected: boolean;
  onSelect: () => void;
  className?: string;
  embedded?: boolean;
}) {
  const { t } = useTranslation();
  const content = (
    <>
      <StarterIcon {...capsule} /> {label}
    </>
  );
  if (capsule.h5_url) {
    let href = capsule.h5_url;
    let extension: URL | undefined;
    try {
      extension = new URL(href, window.location.href);
    } catch {
      // Leave other capsule links unchanged.
    }
    if (
      extension?.origin === window.location.origin &&
      extension.pathname === "/extensions/media-buddy/"
    ) {
      extension.searchParams.set("chat", embedded ? "embedded" : "dashboard");
      href = extension.href;
    }
    const hint = t(
      embedded ? "chatStarters.openPage" : "chatStarters.openPageNewTab",
    );
    return (
      <a
        href={href}
        target={embedded ? "_self" : "_blank"}
        rel="noopener noreferrer"
        className={className}
        title={hint}
        aria-label={`${label} · ${hint}`}
      >
        {content} <ArrowUpRight size={14} aria-hidden="true" />
      </a>
    );
  }
  return (
    <button
      type="button"
      className={className}
      aria-pressed={selected}
      onClick={onSelect}
    >
      {content}
    </button>
  );
}
