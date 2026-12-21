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
import { isWebMenuKey, safeWebMenuUrl } from "../utils/webMenuUrl";
import {
  isPluginAppNavKey,
  buildNavSections,
  type NavItem,
  type NavSection,
} from "./sidebarNav";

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
  const result: NavSection[] = [];
  for (const section of sections) {
    const remaining = section.items.filter((item) => !keys.has(item.key));
    const projected =
      section === group
        ? [
            { items: [entry] },
            ...(remaining.length ? [{ ...section, items: remaining }] : []),
          ]
        : [section];
    for (const next of projected) {
      const previous = result[result.length - 1];
      if (!next.id && previous && !previous.id)
        previous.items.push(...next.items);
      else result.push({ ...next, items: [...next.items] });
    }
  }
  return result;
}

/** Older configurations place ungrouped items before groups. New edits persist both together. */
export function clientMenuRootOrder(surface: MenuSurface): string[] {
  const roots = [
    ...surface.items
      .filter((item) => item.group === null)
      .map((item) => item.key),
    ...surface.groups.map((group) => group.id),
  ];
  return [...new Set([...(surface.root_order ?? []), ...roots])].filter((id) =>
    roots.includes(id),
  );
}

/** Add newly available apps without overwriting published names, placement or visibility. */
export function withPluginMenus(
  surface: MenuSurface,
  catalog: NavSection[],
  names: { name: string; name_en: string },
): MenuSurface {
  const existing = new Set(surface.items.map((item) => item.key));
  const missing = catalog
    .flatMap((section) => section.items)
    .filter((item) => isPluginAppNavKey(item.key) && !existing.has(item.key));
  if (!missing.length) return surface;
  const groups = surface.groups.some((group) => group.id === "apps")
    ? surface.groups
    : [...surface.groups, { id: "apps", ...names, enabled: true }];
  return {
    ...surface,
    groups,
    items: [
      ...surface.items,
      ...missing.map(({ key }) => ({
        key,
        type: "plugin" as const,
        group: "apps",
        enabled: true,
        name: "",
        name_en: "",
        icon: "",
      })),
    ],
  };
}

/** Add optional direct destinations without ever bypassing their route permissions. */
export function clientMenuCatalog(
  user: OctopUser | null,
  mobileEnabled = false,
  options?: Parameters<typeof buildNavSections>[1],
): NavSection[] {
  const sections = buildNavSections(user, { ...options, mobileEnabled });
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
      const url = entry.type === "web" ? safeWebMenuUrl(entry.url) : null;
      const original: NavItem | undefined =
        entry.type === "web"
          ? url && isWebMenuKey(entry.key)
            ? {
                key: entry.key,
                path: `/client-pages/${entry.key}`,
                activePaths: [`/client-pages/${entry.key}`],
                labelKey: "clientMenus.webMenu",
                icon: menuIcon("globe"),
                externalUrl: entry.open_mode === "new_tab" ? url : undefined,
              }
            : undefined
          : byKey.get(entry.key);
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
          label: text(entry.name, entry.name_en) || original.label,
          icon: menuIcon(entry.icon) ?? original.icon,
        },
      ];
    });
  const result: NavSection[] = [];
  const ungrouped = new Map(items(null).map((item) => [item.key, item]));
  for (const id of clientMenuRootOrder(surface)) {
    const group = groups.get(id);
    if (group) {
      const children = items(group.id);
      if (children.length)
        result.push({
          id: group.id,
          title: text(group.name, group.name_en),
          items: children,
        });
    } else {
      const item = ungrouped.get(id);
      if (!item) continue;
      const previous = result[result.length - 1];
      if (previous && !previous.id) previous.items.push(item);
      else result.push({ items: [item] });
    }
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
