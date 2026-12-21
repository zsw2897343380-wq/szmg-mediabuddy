import { describe, expect, it } from "vitest";
import {
  applyClientMenus,
  clientMenuCatalog,
  clientNavigationSections,
  clientMenuRootOrder,
} from "./clientMenus";
import { sectionsFromLayout } from "./sidebarNavLayout";
import type { OctopUser } from "../api/modules/auth";
import type { MenuSurface } from "../api/modules/clientMenus";

const admin = {
  id: 1,
  username: "admin",
  role: "admin",
  permissions: [],
} as OctopUser;
const surface: MenuSurface = {
  menu_visible: true,
  groups: [
    { id: "settings", name: "资源", name_en: "Resources", enabled: true },
  ],
  items: [
    {
      key: "chat",
      name: "",
      name_en: "",
      icon: "",
      enabled: true,
      group: null,
    },
    {
      key: "skills",
      name: "共享技能",
      name_en: "Shared skills",
      icon: "sparkles",
      enabled: true,
      group: "settings",
    },
    {
      key: "connectors",
      name: "",
      name_en: "",
      icon: "",
      enabled: false,
      group: null,
    },
  ],
};
describe("published client navigation", () => {
  it("projects web menus in root/group order without granting built-in permissions", () => {
    const web = {
      key: "web_12345678",
      type: "web" as const,
      name: "新闻工具",
      name_en: "News tools",
      icon: "globe",
      enabled: true,
      group: null,
      url: "https://tools.example.com/app#/home",
      open_mode: "embed" as const,
    };
    const configured: MenuSurface = {
      ...surface,
      root_order: [web.key, "chat", "settings"],
      items: [
        ...surface.items,
        web,
        {
          ...web,
          key: "web_abcdefgh",
          group: "settings",
          open_mode: "new_tab",
        },
      ],
    };
    const user = { ...admin, role: "user", permissions: [] } as OctopUser;
    const result = applyClientMenus(clientMenuCatalog(user), configured, "en");
    const items = result.flatMap((section) => section.items);
    expect(items.map((item) => item.key)).toEqual([
      web.key,
      "chat",
      "web_abcdefgh",
      "projects",
      "library",
    ]);
    expect(items[0]).toMatchObject({
      label: "News tools",
      path: `/client-pages/${web.key}`,
      externalUrl: undefined,
    });
    expect(items[2].externalUrl).toBe(web.url);
    expect(
      applyClientMenus(
        clientMenuCatalog(user),
        { ...configured, groups: [{ ...surface.groups[0], enabled: false }] },
        "zh",
      ).flatMap((section) => section.items.map((item) => item.key)),
    ).toEqual([web.key, "chat", "projects", "library"]);
    const invalid = {
      ...configured,
      items: [...surface.items, { ...web, url: "javascript:alert(1)" }],
    };
    expect(
      applyClientMenus(clientMenuCatalog(user), invalid, "zh")
        .flatMap((section) => section.items)
        .some((item) => item.key === web.key),
    ).toBe(false);
  });

  it("shows newly published web menus with an older personal layout and preserves explicit hiding", () => {
    const published: MenuSurface = {
      ...surface,
      items: [
        ...surface.items,
        {
          key: "web_12345678",
          type: "web",
          name: "网页",
          name_en: "Website",
          icon: "globe",
          enabled: true,
          group: "settings",
          url: "https://tools.example.com/",
        },
      ],
    };
    const sections = applyClientMenus(
      clientMenuCatalog(admin),
      published,
      "zh",
    );
    const layout = { groups: [], items: [{ key: "chat" }] };
    expect(
      sectionsFromLayout(sections, layout)
        .flatMap((section) => section.items)
        .map((item) => item.key),
    ).toEqual(["chat", "web_12345678"]);
    expect(
      sectionsFromLayout(sections, {
        ...layout,
        items: [...layout.items, { key: "web_12345678", hidden: true }],
      })
        .flatMap((section) => section.items)
        .map((item) => item.key),
    ).toEqual(["chat"]);
    expect(
      sectionsFromLayout(
        applyClientMenus(
          clientMenuCatalog(admin),
          { ...published, items: surface.items },
          "zh",
        ),
        layout,
      )
        .flatMap((section) => section.items)
        .map((item) => item.key),
    ).toEqual(["chat"]);
  });
  it.each([
    ["c_capabilities", "chat", "tasks"],
    ["chat", "c_capabilities", "tasks"],
    ["chat", "tasks", "c_capabilities"],
  ])(
    "keeps the capability entry at its configured root position: %s / %s / %s",
    (...root_order) => {
      const configured: MenuSurface = {
        menu_visible: true,
        root_order,
        groups: [
          {
            id: "c_capabilities",
            name: "能力",
            name_en: "Capabilities",
            enabled: true,
          },
        ],
        items: ["chat", "tasks", "skills", "experts", "connectors"].map(
          (key) => ({
            key,
            name: "",
            name_en: "",
            icon: "",
            enabled: true,
            group: ["chat", "tasks"].includes(key) ? null : "c_capabilities",
          }),
        ),
      };
      const sections = applyClientMenus(
        clientMenuCatalog(admin),
        configured,
        "zh",
      );
      const before = sections.map((s) => ({ ...s, items: [...s.items] }));
      const rendered = clientNavigationSections(sections).flatMap(
        (s) => s.items,
      );
      expect(rendered.slice(0, 3).map((i) => i.key)).toEqual(
        root_order.map((id) =>
          id === "c_capabilities" ? "capability-center" : id,
        ),
      );
      expect(rendered.find((i) => i.key === "capability-center")?.path).toBe(
        "/skills",
      );
      expect(sections).toEqual(before);
    },
  );
  it("normalizes root order after regrouping, adding or deleting groups", () => {
    expect(clientMenuRootOrder(surface)).toEqual([
      "chat",
      "connectors",
      "settings",
    ]);
    expect(
      clientMenuRootOrder({
        ...surface,
        root_order: ["settings", "skills", "deleted", "chat", "chat"],
      }),
    ).toEqual(["settings", "chat", "connectors"]);
  });
  it("keeps capability children in one group without granting expert access", () => {
    const hierarchy: MenuSurface = {
      menu_visible: true,
      groups: [
        {
          id: "c_capabilities",
          name: "专家·技能·连接器",
          name_en: "Capabilities",
          enabled: true,
        },
      ],
      items: ["experts", "skills", "connectors"].map((key) => ({
        key,
        group: "c_capabilities",
        enabled: true,
        name: "",
        name_en: "",
        icon: "",
      })),
    };
    const group = applyClientMenus(
      clientMenuCatalog(admin),
      hierarchy,
      "zh",
    ).find((section) => section.id === "c_capabilities");
    expect(group?.items.map((item) => item.path)).toEqual([
      "/experts",
      "/skills",
      "/connectors",
    ]);
    expect(group?.items[0].labelKey).toBe("nav.experts");
    const skillsOnly = {
      ...admin,
      role: "user",
      permissions: ["skills"],
    } as OctopUser;
    const limited = applyClientMenus(
      clientMenuCatalog(skillsOnly),
      hierarchy,
      "zh",
    ).find((section) => section.id === "c_capabilities");
    expect(limited?.items.map((item) => item.key)).toEqual(["skills"]);
    const navigation = clientNavigationSections(
      applyClientMenus(clientMenuCatalog(admin), hierarchy, "zh"),
    );
    const entry = navigation
      .flatMap((section) => section.items)
      .find((item) => item.key === "capability-center");
    expect(entry?.activePaths).toEqual(["/experts", "/skills", "/connectors"]);
    expect(entry?.label).toBe("专家·技能·连接器");
    expect(
      navigation
        .flatMap((section) => section.items)
        .some((item) => ["experts", "skills", "connectors"].includes(item.key)),
    ).toBe(false);
    const limitedNav = clientNavigationSections(
      applyClientMenus(clientMenuCatalog(skillsOnly), hierarchy, "zh"),
    );
    expect(
      limitedNav
        .flatMap((section) => section.items)
        .find((item) => item.key === "capability-center")?.path,
    ).toBe("/skills");
  });
  it("cannot grant access through an enabled menu or restored personal layout", () => {
    const user = {
      ...admin,
      role: "user",
      permissions: ["tasks"],
    } as OctopUser;
    const menu = applyClientMenus(clientMenuCatalog(user), surface, "zh");
    expect(menu.flatMap((s) => s.items).some((i) => i.key === "skills")).toBe(
      false,
    );
    const personal = sectionsFromLayout(menu, {
      groups: [],
      items: [{ key: "connectors" }, { key: "skills" }, { key: "chat" }],
    });
    expect(personal.flatMap((s) => s.items.map((i) => i.key))).toEqual([
      "chat",
    ]);
  });
  it("uses translated labels, hides disabled groups, and preserves administrative entries", () => {
    const menu = applyClientMenus(clientMenuCatalog(admin), surface, "en");
    expect(menu.find((s) => s.id === "settings")?.title).toBe("Resources");
    expect(
      menu.flatMap((s) => s.items).find((i) => i.key === "skills")?.label,
    ).toBe("Shared skills");
    expect(
      menu.flatMap((s) => s.items).some((i) => i.key === "connectors"),
    ).toBe(false);
    expect(
      menu.flatMap((s) => s.items).some((i) => i.key === "admin-client-config"),
    ).toBe(true);
    const disabled = applyClientMenus(
      clientMenuCatalog(admin),
      { ...surface, groups: [{ ...surface.groups[0], enabled: false }] },
      "zh",
    );
    expect(
      disabled.flatMap((s) => s.items).some((i) => i.key === "skills"),
    ).toBe(false);
  });
  it("keeps optional direct entries out until configured, and grants only menu management", () => {
    const defaults = applyClientMenus(
      clientMenuCatalog(admin),
      undefined,
      "zh",
    );
    expect(
      defaults.flatMap((s) => s.items).some((i) => i.key === "skills"),
    ).toBe(false);
    const editor = {
      ...admin,
      role: "user",
      permissions: ["client_menus_manage"],
    } as OctopUser;
    const keys = applyClientMenus(
      clientMenuCatalog(editor),
      surface,
      "zh",
    ).flatMap((s) => s.items.map((i) => i.key));
    expect(keys).toContain("admin-client-config");
    expect(keys).not.toContain("admin-users");
    expect(keys).not.toContain("skills");
  });
});

it("only projects configured plugin apps from the authorized catalog", () => {
  const key = "app:expert-workbench-app:workbench";
  const app = {
    key,
    path: "/apps/expert-workbench-app/workbench",
    label: "专家工作台",
    labelKey: key,
    icon: null,
  };
  const config: MenuSurface = {
    ...surface,
    items: [
      {
        key,
        type: "plugin",
        enabled: true,
        name: "",
        name_en: "",
        icon: "",
        group: null,
      },
    ],
  };
  expect(applyClientMenus([], config, "zh")).toEqual([]);
  const catalog = [{ id: "apps", items: [app] }];
  expect(applyClientMenus(catalog, config, "zh")[0].items).toEqual([app]);
  config.items[0].enabled = false;
  expect(applyClientMenus(catalog, config, "zh")).toEqual([]);
});
