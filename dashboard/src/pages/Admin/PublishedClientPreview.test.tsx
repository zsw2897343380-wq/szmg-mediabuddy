import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import type { MenuConfig, MenuSurface } from "../../api/modules/clientMenus";
import PublishedClientPreview from "./PublishedClientPreview";

const mocks = vi.hoisted(() => ({
  published: vi.fn(),
  management: vi.fn(),
  save: vi.fn(),
  user: { id: 1, role: "admin", permissions: [] as string[] },
}));
vi.mock("../../api/modules/clientMenus", () => ({
  CLIENT_MENUS_CHANGED: "octop:client-menus-changed",
  clientMenusApi: {
    published: mocks.published,
    management: mocks.management,
    save: mocks.save,
  },
}));
vi.mock("../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => mocks.user,
}));
vi.mock("../../hooks/useServerCapabilities", () => ({
  useServerCapabilities: () => ({ mobileEnabled: false }),
}));

function surface(name: string, url: string): MenuSurface {
  return {
    menu_visible: true,
    groups: [],
    root_order: ["tasks", "web_12345678"],
    items: [
      {
        key: "tasks",
        name: "任务",
        name_en: "Tasks",
        icon: "clock",
        enabled: true,
        group: null,
      },
      {
        key: "web_12345678",
        type: "web",
        name,
        name_en: "News",
        icon: "globe",
        enabled: true,
        group: null,
        url,
        open_mode: "embed",
      },
    ],
  };
}
let config: MenuConfig;
function mount(initialSurface: "pc" | "h5" = "pc") {
  return render(
    <MemoryRouter>
      <PublishedClientPreview
        initialSurface={initialSurface}
        onClose={vi.fn()}
      />
    </MemoryRouter>,
  );
}
beforeEach(() => {
  config = {
    pc: surface("PC新闻", "https://pc.example/news"),
    h5: surface("H5新闻", "https://h5.example/news"),
  };
  mocks.user = { id: 1, role: "admin", permissions: [] };
  mocks.published
    .mockReset()
    .mockImplementation(async () => structuredClone(config));
  mocks.management.mockReset();
  mocks.save.mockReset();
});

it("reads the public publication and tests separate PC/H5 embeds without changing configuration", async () => {
  const original = structuredClone(config);
  mount();
  expect(await screen.findByTitle("PC新闻")).toHaveAttribute(
    "src",
    "https://pc.example/news",
  );
  const navigation = screen.getByRole("navigation", {
    name: "clientMenus.publishedNavigation",
  });
  expect(
    within(navigation)
      .getAllByRole("button")
      .map((item) => item.textContent),
  ).toEqual(["任务", "PC新闻"]);
  fireEvent.click(screen.getByRole("tab", { name: "clientMenus.h5" }));
  expect(screen.getByTitle("H5新闻")).toHaveAttribute(
    "src",
    "https://h5.example/news",
  );
  expect(screen.queryByTitle("PC新闻")).not.toBeInTheDocument();
  expect(config).toEqual(original);
  expect(mocks.published).toHaveBeenCalledOnce();
  expect(mocks.management).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
});

it("links built-in features to their real client with separate H5 authentication", async () => {
  mount();
  await screen.findByTitle("PC新闻");
  fireEvent.click(screen.getByRole("button", { name: "任务" }));
  expect(
    screen.getByRole("link", { name: "clientMenus.openClientPage" }),
  ).toHaveAttribute("href", "/tasks");
  fireEvent.click(screen.getByRole("tab", { name: "clientMenus.h5" }));
  fireEvent.click(screen.getByRole("button", { name: "任务" }));
  const link = screen.getByRole("link", { name: "clientMenus.openClientPage" });
  expect(link).toHaveAttribute("href", "/embed/dyxz/tasks");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

it("keeps hidden H5 navigation separate from diagnostic web tests and excludes disabled groups", async () => {
  config.h5.menu_visible = false;
  config.h5.groups.push({
    id: "disabled",
    name: "已停用分组",
    name_en: "Disabled",
    enabled: false,
  });
  config.h5.items.push({
    ...config.h5.items[1],
    key: "web_abcdefgh",
    name: "已停用网页",
    group: "disabled",
  });
  config.h5.items.push({
    ...config.h5.items[1],
    key: "web_87654321",
    name: "关闭的网页",
    enabled: false,
  });
  mount("h5");
  expect(await screen.findByTitle("H5新闻")).toHaveAttribute(
    "src",
    "https://h5.example/news",
  );
  expect(screen.getByText("clientMenus.hiddenPreview")).toBeInTheDocument();
  expect(
    screen.queryByRole("navigation", {
      name: "clientMenus.publishedNavigation",
    }),
  ).not.toBeInTheDocument();
  const tests = screen.getByRole("navigation", {
    name: "clientMenus.publishedWebTests",
  });
  expect(within(tests).getAllByRole("button")).toHaveLength(1);
  expect(screen.queryByText("已停用网页")).not.toBeInTheDocument();
  expect(screen.queryByText("关闭的网页")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "任务" }),
  ).not.toBeInTheDocument();
  expect(config.h5.menu_visible).toBe(false);
  expect(mocks.save).not.toHaveBeenCalled();
});

it("uses the current account's permissions without adding administrative entries", async () => {
  mocks.user = { id: 2, role: "user", permissions: ["client_menus_manage"] };
  mount();
  await screen.findByTitle("PC新闻");
  const navigation = screen.getByRole("navigation", {
    name: "clientMenus.publishedNavigation",
  });
  expect(within(navigation).getAllByRole("button")).toHaveLength(1);
  expect(
    screen.queryByRole("button", { name: "任务" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "clientMenus.title" }),
  ).not.toBeInTheDocument();
});

it("does not show stale content as live when publication refresh fails, and can retry", async () => {
  mount();
  await screen.findByTitle("PC新闻");
  mocks.published.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(
    screen.getByRole("button", { name: "clientMenus.refreshPublished" }),
  );
  expect(await screen.findByText("clientMenus.failed")).toBeInTheDocument();
  expect(screen.queryByTitle("PC新闻")).not.toBeInTheDocument();
  expect(screen.queryByText("clientMenus.live")).not.toBeInTheDocument();
  config.pc.items[1].url = "https://pc.example/new-publication";
  fireEvent.click(screen.getByRole("button", { name: "common.retry" }));
  await waitFor(() =>
    expect(screen.getByTitle("PC新闻")).toHaveAttribute(
      "src",
      "https://pc.example/new-publication",
    ),
  );
});
