import {
  MessageSquare,
  Bot,
  BookOpen,
  Sparkles,
  Puzzle,
  Timer,
  ChartNoAxesColumn,
  Folder,
  Globe,
  Monitor,
  Users,
  GraduationCap,
} from "lucide-react";
import type { OctopUser } from "../api/modules/auth";
import type { MenuSurface } from "../api/modules/clientMenus";
import { canAccessPath } from "../utils/permissions";
import { buildNavSections, type NavItem, type NavSection } from "./sidebarNav";

export const menuIcons = {
  message: MessageSquare,
  bot: Bot,
  book: BookOpen,
  sparkles: Sparkles,
  puzzle: Puzzle,
  clock: Timer,
  chart: ChartNoAxesColumn,
  folder: Folder,
  globe: Globe,
  monitor: Monitor,
  users: Users,
};
export function menuIcon(name: string) {
  const Icon = menuIcons[name as keyof typeof menuIcons];
  return Icon ? (
    <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
  ) : undefined;
}

/** Client navigation presents capability children as tabs behind one entry. */
export function clientNavigationSections(sections: NavSection[]): NavSection[] {
  const group = sections.find((section) => section.id === "c_capabilities");
  if (!group?.items.length) return sections;
  const keys = new Set(["experts", "skills", "connectors"]);
  const children = group.items.filter((item) => keys.has(item.key));
  if (!children.length) return sections;
  const entry: NavItem = {
    key: "capability-center",
    path: children[0].path,
    activePaths: children.map((item) => item.path),
    labelKey: "capabilityCenter.title",
    label: group.title,
    icon: <GraduationCap size={16} strokeWidth={1.8} aria-hidden />,
  };
  const result = sections
    .map((section) =>
      section === group
        ? {
            ...section,
            items: section.items.filter((item) => !keys.has(item.key)),
          }
        : { ...section, items: [...section.items] },
    )
    .filter((section) => section.items.length);
  const top = result.find((section) => !section.id);
  if (top) {
    const chatIndex = top.items.findIndex((item) => item.key === "chat");
    top.items.splice(chatIndex + 1, 0, entry);
  } else result.unshift({ items: [entry] });
  return result;
}

/** Add optional direct destinations without ever bypassing their route permissions. */
export function clientMenuCatalog(
  user: OctopUser | null,
  mobileEnabled = false,
): NavSection[] {
  const sections = buildNavSections(user, { mobileEnabled });
  const extras: NavItem[] = [
    {
      key: "skills",
      path: "/skills",
      labelKey: "nav.skills",
      icon: menuIcon("sparkles"),
    },
    {
      key: "connectors",
      path: "/connectors",
      labelKey: "nav.connectors",
      icon: menuIcon("puzzle"),
    },
  ].filter((item) => canAccessPath(user, item.path));
  return [...sections, { id: "optional", items: extras }];
}

/** Metadata is applied AFTER the permission-filtered catalog is built. */
export function applyClientMenus(
  catalog: NavSection[],
  surface: MenuSurface | undefined,
  language: string,
): NavSection[] {
  if (!surface) return catalog.filter((s) => s.id !== "optional");
  const byKey = new Map(
    catalog.flatMap((s) => s.items.map((i) => [i.key, i] as const)),
  );
  // The configured hierarchy splits the legacy capability-center entry into
  // three destinations; its fallback URL must not masquerade as an expert link.
  const experts = byKey.get("experts");
  if (experts?.path === "/experts")
    byKey.set("experts", { ...experts, labelKey: "nav.experts" });
  else byKey.delete("experts");
  const configured = new Set(surface.items.map((i) => i.key));
  const groups = new Map(surface.groups.map((g) => [g.id, g]));
  const text = (zh: string, en: string) =>
    language.startsWith("zh") ? zh : en || zh;
  const items = (group: string | null): NavItem[] =>
    surface.items.flatMap((entry) => {
      const original = byKey.get(entry.key);
      if (
        !original ||
        !entry.enabled ||
        entry.group !== group ||
        (group && !groups.get(group)?.enabled)
      )
        return [];
      return [
        {
          ...original,
          label: text(entry.name, entry.name_en) || undefined,
          icon: menuIcon(entry.icon) ?? original.icon,
        },
      ];
    });
  const result: NavSection[] = [{ items: items(null) }];
  for (const group of surface.groups) {
    const children = items(group.id);
    if (children.length)
      result.push({
        id: group.id,
        title: text(group.name, group.name_en),
        items: children,
      });
  }
  // Administrative/control-only entries cannot be disabled by client configuration.
  for (const section of catalog) {
    const remaining = section.items.filter((i) => !configured.has(i.key));
    if (!remaining.length) continue;
    const existing = section.id && result.find((s) => s.id === section.id);
    if (existing) existing.items.push(...remaining);
    else result.push({ ...section, items: remaining });
  }
  return result;
}
