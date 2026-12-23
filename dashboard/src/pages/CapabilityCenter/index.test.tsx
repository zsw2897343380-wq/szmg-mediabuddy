import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import type { MenuConfig, MenuSurface } from "../../api/modules/clientMenus";
import CapabilityCenter from ".";

const mocks = vi.hoisted(() => ({
  menus: null as MenuConfig | null,
  embedded: false,
  role: "user",
  permissions: ["experts", "skills", "connector_builtin"],
}));
vi.mock("../../hooks/useClientMenus", () => ({
  useClientMenus: () => mocks.menus,
}));
vi.mock("../../api/embeddedSession", () => ({
  isDyxzEmbedded: () => mocks.embedded,
}));
vi.mock("../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    id: 1,
    role: mocks.role,
    permissions: mocks.permissions,
  }),
}));
vi.mock("../../context/AgentContext", () => ({
  useAgent: () => ({ activeAgentId: "agent" }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "zh" } }),
}));
vi.mock("../Experts", () => ({ default: () => <div>expert content</div> }));
vi.mock("../Agent/Connectors", () => ({
  default: () => <div>connector content</div>,
}));
vi.mock("../SkillPackages", () => ({ default: () => null }));
vi.mock("./SkillCatalog", () => ({ default: () => <div>skill content</div> }));
vi.mock("../../layouts/PageShell", () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

function surface(keys: string[]): MenuSurface {
  return {
    menu_visible: true,
    groups: [
      {
        id: "c_capabilities",
        name: "能力",
        name_en: "Capabilities",
        enabled: true,
      },
    ],
    items: keys.map((key) => ({
      key,
      name: "",
      name_en: "",
      icon: "",
      enabled: true,
      group: "c_capabilities",
    })),
  };
}
beforeEach(() => {
  mocks.embedded = false;
  mocks.role = "user";
  mocks.permissions = ["experts", "skills", "connector_builtin"];
  mocks.menus = {
    pc: surface(["experts", "skills", "connectors"]),
    h5: surface(["connectors", "experts", "skills"]),
  };
});
it("uses route links to switch the content behind a single capability entry", async () => {
  render(
    <MemoryRouter initialEntries={["/experts"]}>
      <CapabilityCenter />
    </MemoryRouter>,
  );
  expect(await screen.findByText("expert content")).toBeInTheDocument();
  const nav = screen.getByRole("navigation");
  expect(
    within(nav)
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual(["nav.experts", "nav.skills", "nav.connectors"]);
  fireEvent.click(within(nav).getByRole("link", { name: "nav.skills" }));
  expect(await screen.findByText("skill content")).toBeInTheDocument();
  expect(within(nav).getByRole("link", { name: "nav.skills" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});
it("uses published H5 order for guests without management permissions", async () => {
  mocks.embedded = true;
  mocks.permissions = [];
  mocks.menus!.h5.items[0].name = "我的连接";
  render(
    <MemoryRouter
      basename="/embed/dyxz"
      initialEntries={["/embed/dyxz/connectors"]}
    >
      <CapabilityCenter />
    </MemoryRouter>,
  );
  expect(await screen.findByText("connector content")).toBeInTheDocument();
  const links = within(screen.getByRole("navigation")).getAllByRole("link");
  expect(links.map((link) => link.textContent)).toEqual([
    "我的连接",
    "nav.experts",
    "nav.skills",
  ]);
  expect(links[2]).toHaveAttribute("href", "/embed/dyxz/skills");
});
it("does not display disabled child tabs", () => {
  mocks.menus!.pc.items[1].enabled = false;
  render(
    <MemoryRouter initialEntries={["/experts"]}>
      <CapabilityCenter />
    </MemoryRouter>,
  );
  expect(
    within(screen.getByRole("navigation")).queryByRole("link", {
      name: "nav.skills",
    }),
  ).toBeNull();
});

it("ignores PC child visibility, labels and ordering for administrators", () => {
  mocks.role = "admin";
  mocks.permissions = [];
  mocks.menus!.pc.items.reverse();
  mocks.menus!.pc.items[0].name = "自定义连接器";
  mocks.menus!.pc.groups[0].enabled = false;
  render(
    <MemoryRouter initialEntries={["/experts"]}>
      <CapabilityCenter />
    </MemoryRouter>,
  );
  expect(
    within(screen.getByRole("navigation"))
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual(["nav.experts", "nav.skills", "nav.connectors"]);
});

it("continues using published H5 child configuration for administrators", () => {
  mocks.role = "admin";
  mocks.embedded = true;
  mocks.menus!.h5.items[0].name = "我的连接";
  mocks.menus!.h5.items[1].enabled = false;
  render(
    <MemoryRouter initialEntries={["/connectors"]}>
      <CapabilityCenter />
    </MemoryRouter>,
  );
  expect(
    within(screen.getByRole("navigation"))
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual(["我的连接", "nav.skills"]);
});

it("keeps PC tabs permission-filtered when all H5 resources are published", async () => {
  mocks.permissions = ["skills"];
  render(
    <MemoryRouter initialEntries={["/skills"]}>
      <CapabilityCenter />
    </MemoryRouter>,
  );
  expect(await screen.findByText("skill content")).toBeInTheDocument();
  expect(
    within(screen.getByRole("navigation"))
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual(["nav.skills"]);
});
