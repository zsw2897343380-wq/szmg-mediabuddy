import { describe, expect, it } from "vitest";
import {
  SIDEBAR_GROUPED_NAV_KEYS,
  SIDEBAR_NAV_KEYS,
  buildNavSections,
  isGroupedNavKey,
} from "./sidebarNav";
import type { OctopUser } from "../api/modules/auth";

const adminUser = {
  id: 1,
  username: "admin",
  role: "admin",
  permissions: ["*"],
} as OctopUser;

describe("sidebarNav", () => {
  it("uses main module permissions for the capability entry", () => {
    const limited = {
      ...adminUser,
      role: "user",
      permissions: ["connector_builtin"],
    } as OctopUser;
    const items = buildNavSections(limited).flatMap((section) => section.items);
    expect(items.find((item) => item.key === "experts")?.path).toBe(
      "/connectors",
    );
    expect(items.find((item) => item.key === "chat")?.path).toBe("/chat");
    expect(
      buildNavSections(adminUser)[0].items.find((item) => item.key === "chat")
        ?.path,
    ).toBe("/assistants");
  });
  it("marks catalog keys as grouped", () => {
    for (const key of SIDEBAR_GROUPED_NAV_KEYS) {
      expect(isGroupedNavKey(key)).toBe(true);
    }
    expect(isGroupedNavKey("chat")).toBe(false);
    expect(isGroupedNavKey("experts")).toBe(false);
  });

  it("places grouped keys only under sections with groupKey", () => {
    const sections = buildNavSections(adminUser, { mobileEnabled: true });
    const flatKeys = new Set(
      sections
        .filter((s) => !s.groupKey)
        .flatMap((s) => s.items.map((i) => i.key)),
    );
    const groupedKeys = new Set(
      sections
        .filter((s) => s.groupKey)
        .flatMap((s) => s.items.map((i) => i.key)),
    );
    for (const key of groupedKeys) {
      expect(isGroupedNavKey(key)).toBe(true);
      expect(flatKeys.has(key)).toBe(false);
    }
    for (const key of flatKeys) {
      expect(isGroupedNavKey(key)).toBe(false);
    }
  });

  it("groups skills and connectors under the capability center", () => {
    const keys = buildNavSections(adminUser, { mobileEnabled: true }).flatMap(
      (section) => section.items.map((item) => item.key),
    );
    expect(new Set(keys)).toEqual(
      new Set(
        SIDEBAR_NAV_KEYS.filter(
          (key) =>
            ![
              "connectors",
              "skill-packages",
              "skills",
              "admin-chat-starters",
              "capability-center",
            ].includes(key),
        ),
      ),
    );
    const grouped = buildNavSections(adminUser, { mobileEnabled: true }).filter(
      (section) => section.id,
    );
    expect(grouped.map((section) => section.id)).toEqual([
      "settings",
      "control",
      "admin",
    ]);
  });

  it("opens Memory through Personalization for users with memory access", () => {
    const user = {
      ...adminUser,
      role: "user" as const,
      permissions: ["memory"],
    };
    const items = buildNavSections(user).flatMap((section) => section.items);

    expect(items.map(({ key, path }) => [key, path])).toEqual([
      ["chat", "/chat"],
      ["projects", "/projects"],
      ["library", "/library"],
      ["personalization", "/personalization/memory"],
    ]);
  });
});
