import { prepareMediaSession } from "../api/modules/mediaReferences";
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
    const mediaBuddy =
      extension &&
      extension.origin === window.location.origin &&
      /^\/extensions\/media-buddy(?:\/index\.html|\/)?$/.test(
        extension.pathname,
      );
    if (mediaBuddy && extension) {
      extension.pathname = "/extensions/media-buddy/";
      extension.searchParams.set("chat", embedded ? "embedded" : "dashboard");
      href = extension.href;
    }
    const sameTab = embedded || mediaBuddy;
    const hint = t(
      sameTab ? "chatStarters.openPage" : "chatStarters.openPageNewTab",
    );
    return (
      <a
        href={href}
        onClick={
          mediaBuddy &&
          !["127.0.0.1", "localhost", "[::1]"].includes(
            window.location.hostname,
          )
            ? async (event) => {
                if (
                  event.ctrlKey ||
                  event.metaKey ||
                  event.shiftKey ||
                  event.altKey
                )
                  return;
                event.preventDefault();
                const link = event.currentTarget;
                if (link.getAttribute("aria-busy") === "true") return;
                link.setAttribute("aria-busy", "true");
                try {
                  await prepareMediaSession();
                } catch {
                  // Manual sign-in remains available when the grant cannot be issued.
                } finally {
                  link.removeAttribute("aria-busy");
                }
                if (link.isConnected) window.location.assign(href);
              }
            : undefined
        }
        target={sameTab ? "_self" : "_blank"}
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
