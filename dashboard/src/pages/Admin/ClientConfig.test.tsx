import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import type { MenuConfig } from "../../api/modules/clientMenus";
import ClientConfigPage from "./ClientConfig";

const mocks = vi.hoisted(() => ({
  apps: vi.fn(),
  save: vi.fn(),
  published: vi.fn(),
  config: null as MenuConfig | null,
}));
vi.mock("../../hooks/usePluginApps", () => ({ usePluginApps: mocks.apps }));
vi.mock("../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ id: 1, role: "admin", permissions: [] }),
}));
vi.mock("../../hooks/useServerCapabilities", () => ({
  useServerCapabilities: () => ({ mobileEnabled: false }),
}));
vi.mock("react-i18next", () => {
  const t = (key: string, values?: { name?: string }) =>
    values?.name ? `${key}:${values.name}` : key;
  return { useTranslation: () => ({ t, i18n: { language: "zh" } }) };
});
vi.mock("../../layouts/PageShell", () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("../../api/modules/clientMenus", () => ({
  CLIENT_MENUS_CHANGED: "octop:client-menus-changed",
  clientMenusApi: {
    published: mocks.published,
    management: async () => ({
      revision: 0,
      draft: structuredClone(mocks.config),
      published: structuredClone(mocks.config),
      published_at: null,
    }),
    save: mocks.save,
  },
}));
beforeEach(() => {
  mocks.apps.mockReturnValue([]);
  const surface = {
    menu_visible: true,
    root_order: ["chat"],
    groups: [],
    items: [
      {
        key: "chat",
        name: "",
        name_en: "",
        icon: "",
        enabled: true,
        group: null,
      },
    ],
  };
  mocks.config = { pc: structuredClone(surface), h5: structuredClone(surface) };
  mocks.published
    .mockReset()
    .mockImplementation(async () => structuredClone(mocks.config));
  mocks.save.mockReset().mockImplementation(async (config: MenuConfig) => ({
    revision: 1,
    draft: config,
    published: mocks.config,
    published_at: null,
  }));
});

it("validates web addresses and adds a PC draft without changing H5", async () => {
  render(
    <MemoryRouter>
      <ClientConfigPage />
    </MemoryRouter>,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "clientMenus.addWebMenu" }),
  );
  const dialog = screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("clientMenus.name"), {
    target: { value: "新闻工具" },
  });
  fireEvent.change(within(dialog).getByLabelText("clientMenus.name_en"), {
    target: { value: "News tools" },
  });
  fireEvent.change(within(dialog).getByLabelText("clientMenus.webUrl"), {
    target: { value: "javascript:alert(1)" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "OK" }));
  expect(
    await within(dialog).findByText("clientMenus.invalidUrl"),
  ).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("clientMenus.webUrl"), {
    target: { value: "https://tools.example/app#/home" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "OK" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  // Testing the publication must neither publish this new draft nor discard it.
  fireEvent.click(
    screen.getByRole("button", { name: "clientMenus.viewPublished" }),
  );
  const preview = await screen.findByRole("dialog", {
    name: "clientMenus.viewPublished",
  });
  await waitFor(() => expect(mocks.published).toHaveBeenCalledOnce());
  expect(within(preview).queryByText("新闻工具")).not.toBeInTheDocument();
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.click(
    within(preview).getByRole("button", {
      name: "clientMenus.backToManagement",
    }),
  );
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  fireEvent.click(screen.getByRole("button", { name: "clientMenus.save" }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  const saved = mocks.save.mock.calls[0][0] as MenuConfig;
  expect(saved.pc.items.at(-1)).toMatchObject({
    type: "web",
    name: "新闻工具",
    url: "https://tools.example/app#/home",
    open_mode: "embed",
    enabled: true,
  });
  expect(saved.pc.root_order?.at(-1)).toMatch(/^web_/);
  expect(saved.h5.items).toEqual(mocks.config!.h5.items);
});

it("lists projects on PC and H5 and saves their switches independently", async () => {
  for (const surface of [mocks.config!.pc, mocks.config!.h5]) {
    surface.items.push({
      key: "projects",
      name: "",
      name_en: "",
      icon: "",
      enabled: true,
      group: null,
    });
    surface.root_order?.push("projects");
  }
  render(
    <MemoryRouter>
      <ClientConfigPage />
    </MemoryRouter>,
  );
  const pc = await screen.findByRole("switch", {
    name: "clientMenus.enableItem:projects.title",
  });
  expect(pc).toBeChecked();
  fireEvent.click(pc);
  fireEvent.click(screen.getByRole("tab", { name: "clientMenus.h5" }));
  expect(
    screen.getByRole("switch", {
      name: "clientMenus.enableItem:projects.title",
    }),
  ).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "clientMenus.save" }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  const saved = mocks.save.mock.calls[0][0] as MenuConfig;
  expect(saved.pc.items.find((item) => item.key === "projects")?.enabled).toBe(
    false,
  );
  expect(saved.h5.items.find((item) => item.key === "projects")?.enabled).toBe(
    true,
  );
});

it("toggles all child menus when a parent group is toggled", async () => {
  mocks.config!.pc = {
    menu_visible: true,
    root_order: ["chat", "c_testing1"],
    groups: [
      {
        id: "c_testing1",
        name: "能力中心",
        name_en: "Capabilities",
        enabled: true,
      },
    ],
    items: [
      ...mocks.config!.pc.items,
      {
        key: "experts",
        name: "专家",
        name_en: "Experts",
        icon: "",
        enabled: true,
        group: "c_testing1",
      },
      {
        key: "skills",
        name: "技能",
        name_en: "Skills",
        icon: "",
        enabled: true,
        group: "c_testing1",
      },
    ],
  };

  render(
    <MemoryRouter>
      <ClientConfigPage />
    </MemoryRouter>,
  );

  const parent = await screen.findByRole("switch", {
    name: "clientMenus.enableItem:能力中心",
  });
  fireEvent.click(parent);
  expect(parent).not.toBeChecked();
  expect(
    screen.getByRole("switch", {
      name: "clientMenus.enableItem:专家",
    }),
  ).not.toBeChecked();
  expect(
    screen.getByRole("switch", {
      name: "clientMenus.enableItem:技能",
    }),
  ).not.toBeChecked();

  fireEvent.click(screen.getByRole("button", { name: "clientMenus.save" }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  const disabled = mocks.save.mock.calls[0][0] as MenuConfig;
  expect(disabled.pc.groups[0].enabled).toBe(false);
  expect(
    disabled.pc.items
      .filter((item) => item.group === "c_testing1")
      .every((item) => !item.enabled),
  ).toBe(true);

  fireEvent.click(parent);
  expect(parent).toBeChecked();
  expect(
    screen.getByRole("switch", {
      name: "clientMenus.enableItem:专家",
    }),
  ).toBeChecked();
  expect(
    screen.getByRole("switch", {
      name: "clientMenus.enableItem:技能",
    }),
  ).toBeChecked();

  fireEvent.click(screen.getByRole("button", { name: "clientMenus.save" }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
  const enabled = mocks.save.mock.calls[1][0] as MenuConfig;
  expect(enabled.pc.groups[0].enabled).toBe(true);
  expect(
    enabled.pc.items
      .filter((item) => item.group === "c_testing1")
      .every((item) => item.enabled),
  ).toBe(true);
});

it("adds Expert Workbench to both menus and saves independent visibility", async () => {
  const key = "app:expert-workbench-app:workbench";
  mocks.apps.mockReturnValue([
    {
      key,
      plugin_id: "expert-workbench-app",
      app_id: "workbench",
      name: "Expert Workbench",
      labels: { zh: "专家工作台" },
    },
  ]);
  render(
    <MemoryRouter>
      <ClientConfigPage />
    </MemoryRouter>,
  );
  const toggle = await screen.findByRole("switch", {
    name: "clientMenus.enableItem:专家工作台",
  });
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole("button", { name: "clientMenus.save" }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  const saved = mocks.save.mock.calls[0][0] as MenuConfig;
  expect(saved.pc.items.find((item) => item.key === key)).toMatchObject({
    type: "plugin",
    enabled: false,
    group: "apps",
  });
  expect(saved.h5.items.find((item) => item.key === key)).toMatchObject({
    enabled: true,
  });
});
