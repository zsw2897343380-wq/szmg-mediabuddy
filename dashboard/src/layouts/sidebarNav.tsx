import { memoryPaths } from "../routes/memoryPaths";
import type { ReactNode } from "react";
import {
  Monitor,
  Bot,
  Timer,
  SlidersHorizontal,
  Waypoints,
  BookOpen,
  FolderOpen,
  Cpu,
  Users as UsersIcon,
  Activity,
  Share2,
  Cloudy,
  Sparkles,
  Puzzle,
  HardDrive,
  GraduationCap,
  Shield,
  PanelsTopLeft,
} from "lucide-react";
import type { OctopUser } from "../api/modules/auth";
import { navAllowed, userCan } from "../utils/permissions";

export const EXPANDED_WIDTH = 280;
export const COLLAPSED_WIDTH = 48;

const iconSize = 16;
const iconStroke = 1.8;

const PERSONALIZATION_NAV_TABS = [
  { key: "skills", path: "/personalization/skills" },
  { key: "subagents", path: "/personalization/subagents" },
  { key: "tools", path: "/personalization/tools" },
  { key: "agent_plugins", path: "/personalization/plugins" },
  { key: "mbti", path: "/personalization/mbti" },
  { key: "memory", path: "/personalization/memory" },
  { key: "memory_defaults", path: memoryPaths.global },
] as const;

function personalizationNavPath(user: OctopUser | null): string {
  for (const tab of PERSONALIZATION_NAV_TABS) {
    if (userCan(user, tab.key)) return tab.path;
  }
  return PERSONALIZATION_NAV_TABS[0].path;
}

export interface NavItem {
  key: string;
  path: string;
  icon: ReactNode;
  labelKey: string;
  label?: string;
  activePaths?: string[];
  badge?: string;
  /** An explicit external link, opened without sharing the Octop window. */
  externalUrl?: string;
}

export interface NavSection {
  /** Stable group id. Omitted for the ungrouped block at the top. */
  id?: string;
  /** Built-in label key. Omitted when {@link title} is set or the block is ungrouped. */
  groupKey?: string;
  /** User-defined group title. Wins over {@link groupKey}. */
  title?: string;
  items: NavItem[];
}

/** Every nav item key the sidebar can show. Keep in sync with `SIDEBAR_NAV_KEYS` in `octop.infra.users.preferences`. */
export const SIDEBAR_NAV_KEYS = [
  "chat",
  "skills",
  "experts",
  "projects",
  "capability-center",
  "tasks",
  "token-usage",
  "personalization",
  "channels",
  "connectors",
  "skill-packages",
  "knowledge-bases",
  "library",
  "bridge",
  "workbench",
  "remote-desktop",
  "acp",
  "admin-users",
  "admin-shared-skills",
  "admin-shared-experts",
  "admin-chat-starters",
  "admin-client-config",
  "models",
  "admin-storage",
  "admin-stored-files",
  "admin-plugins",
  "admin-security",
  "admin-advanced",
] as const;

export const BUILTIN_NAV_GROUP_IDS = ["settings", "control", "admin"] as const;

const BUILTIN_NAV_GROUP_LABEL_KEYS: Record<
  (typeof BUILTIN_NAV_GROUP_IDS)[number],
  string
> = {
  settings: "nav.settings",
  control: "nav.control",
  admin: "nav.admin",
};

export function isBuiltinNavGroupId(id: string): boolean {
  return (BUILTIN_NAV_GROUP_IDS as readonly string[]).includes(id);
}

export function builtinNavGroupLabelKey(id: string): string | null {
  if (!isBuiltinNavGroupId(id)) return null;
  return BUILTIN_NAV_GROUP_LABEL_KEYS[
    id as (typeof BUILTIN_NAV_GROUP_IDS)[number]
  ];
}

export function navSectionLabel(
  section: NavSection,
  translate: (key: string) => string,
): string {
  if (section.title) return section.title;
  if (section.groupKey) return translate(section.groupKey);
  return "";
}

/**
 * Catalog of nav item keys that live under settings / control / admin groups.
 * Permission-independent — used for pane/route helpers; visibility still
 * comes from {@link buildNavSections}.
 */
export const SIDEBAR_GROUPED_NAV_KEYS = [
  "token-usage",
  "personalization",
  "channels",
  "connectors",
  "skill-packages",
  "bridge",
  "workbench",
  "remote-desktop",
  "acp",
  "admin-users",
  "admin-shared-skills",
  "admin-shared-experts",
  "admin-chat-starters",
  "admin-client-config",
  "models",
  "admin-storage",
  "admin-stored-files",
  "admin-plugins",
  "admin-security",
  "admin-advanced",
  "agent-config",
] as const;

const GROUPED_NAV_KEY_SET = new Set<string>(SIDEBAR_GROUPED_NAV_KEYS);

export function isGroupedNavKey(key: string): boolean {
  return GROUPED_NAV_KEY_SET.has(key);
}

export function buildNavSections(
  user: OctopUser | null,
  opts?: { mobileEnabled?: boolean },
): NavSection[] {
  const topItems: NavItem[] = [
    {
      key: "chat",
      path: navAllowed(user, "experts") ? "/assistants" : "/chat",
      icon: <Bot size={iconSize} strokeWidth={iconStroke} />,
      labelKey: navAllowed(user, "experts") ? "nav.assistant" : "nav.chat",
      badge: "BETA",
    },
  ];
  const centerPath = navAllowed(user, "experts")
    ? "/experts"
    : userCan(user, "skills") ||
      userCan(user, "skill_builtin") ||
      userCan(user, "skill_market")
    ? "/skills"
    : navAllowed(user, "skill-packages")
    ? "/skill-packages"
    : navAllowed(user, "connectors")
    ? "/connectors"
    : null;
  if (centerPath) {
    topItems.push({
      key: "experts",
      path: centerPath,
      icon: <GraduationCap size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "capabilityCenter.title",
    });
  }
  if (user) {
    topItems.push({
      key: "projects",
      path: "/projects",
      icon: <FolderOpen size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "projects.title",
    });
  }
  if (navAllowed(user, "tasks")) {
    topItems.push({
      key: "tasks",
      path: "/tasks",
      icon: <Timer size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.tasks",
    });
  }
  if (navAllowed(user, "knowledge-bases")) {
    topItems.push({
      key: "knowledge-bases",
      path: "/knowledge-bases",
      icon: <BookOpen size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.knowledgeBases",
    });
  }
  if (user) {
    topItems.push({
      key: "library",
      path: "/library",
      icon: <FolderOpen size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.library",
    });
  }
  const sections: NavSection[] = [{ items: topItems }];

  const settingsItems: NavItem[] = [];
  if (navAllowed(user, "personalization")) {
    settingsItems.push({
      key: "personalization",
      path: personalizationNavPath(user),
      icon: <Sparkles size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.personalization",
    });
  }
  if (navAllowed(user, "channels")) {
    settingsItems.push({
      key: "channels",
      path: "/personalization/channels",
      icon: <Waypoints size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.channels",
    });
  }
  if (navAllowed(user, "token-usage")) {
    settingsItems.push({
      key: "token-usage",
      path: "/token-usage",
      icon: <Activity size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.tokenUsage",
    });
  }
  if (navAllowed(user, "bridge")) {
    settingsItems.push({
      key: "bridge",
      path: "/bridge",
      icon: <Cloudy size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.bridge",
    });
  }
  if (settingsItems.length > 0) {
    sections.push({
      id: "settings",
      groupKey: "nav.settings",
      items: settingsItems,
    });
  }

  const controlItems: NavItem[] = [];
  if (navAllowed(user, "workbench")) {
    controlItems.push({
      key: "workbench",
      path: "/workbench",
      icon: <PanelsTopLeft size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.workbench",
    });
  }
  // Server desktop + phone share one nav entry; phone tab also needs host capability.
  if (
    userCan(user, "desktop") ||
    (opts?.mobileEnabled && userCan(user, "mobile"))
  ) {
    controlItems.push({
      key: "remote-desktop",
      path: "/remote-desktop",
      icon: <Monitor size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.remoteDesktop",
    });
  }
  // ACP: no module key this round — admin role only.
  if (navAllowed(user, "acp")) {
    controlItems.push({
      key: "acp",
      path: "/acp",
      icon: <Share2 size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.acp",
    });
  }
  if (controlItems.length > 0) {
    sections.push({
      id: "control",
      groupKey: "nav.control",
      items: controlItems,
    });
  }

  const adminItems: NavItem[] = [];
  if (navAllowed(user, "admin-client-config")) {
    adminItems.push({
      key: "admin-client-config",
      path: "/admin/client-config",
      icon: <Share2 size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "clientMenus.title",
    });
  }
  if (navAllowed(user, "admin-shared-skills")) {
    adminItems.push({
      key: "admin-shared-skills",
      path: "/admin/shared-skills",
      icon: <Share2 size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "sharedSkills.title",
    });
  }
  if (navAllowed(user, "admin-shared-experts")) {
    adminItems.push({
      key: "admin-shared-experts",
      path: "/admin/shared-experts",
      icon: <Share2 size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "sharedExperts.title",
    });
  }
  if (navAllowed(user, "admin-users")) {
    adminItems.push({
      key: "admin-users",
      path: "/admin/users",
      icon: <UsersIcon size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.adminUsers",
    });
  }
  if (navAllowed(user, "models")) {
    adminItems.push({
      key: "models",
      path: "/admin/models",
      icon: <Cpu size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.models",
    });
  }
  if (navAllowed(user, "admin-storage")) {
    adminItems.push({
      key: "admin-storage",
      path: "/admin/backend",
      icon: <HardDrive size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.adminStorage",
    });
  }
  if (navAllowed(user, "admin-stored-files")) {
    adminItems.push({
      key: "admin-stored-files",
      path: "/admin/stored-files",
      icon: <HardDrive size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "fileStorage.filesTitle",
    });
  }
  if (navAllowed(user, "admin-plugins")) {
    adminItems.push({
      key: "admin-plugins",
      path: "/admin/plugins",
      icon: <Puzzle size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.adminPlugins",
    });
  }
  if (navAllowed(user, "admin-security")) {
    adminItems.push({
      key: "admin-security",
      path: "/admin/security",
      icon: <Shield size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.security",
    });
  }
  if (navAllowed(user, "admin-advanced")) {
    adminItems.push({
      key: "admin-advanced",
      path: "/admin/advanced",
      icon: <SlidersHorizontal size={iconSize} strokeWidth={iconStroke} />,
      labelKey: "nav.adminAdvanced",
    });
  }
  if (adminItems.length > 0) {
    sections.push({ id: "admin", groupKey: "nav.admin", items: adminItems });
  }
  return sections;
}
