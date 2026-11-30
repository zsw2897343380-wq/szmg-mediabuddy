import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OctopUser } from "../api/modules/auth";
import type { MenuConfig } from "../api/modules/clientMenus";
import { CurrentUserProvider } from "../hooks/useCurrentUser";

// Sidebar's import graph reaches pdfjs, which reads DOMMatrix at load time.
vi.hoisted(() => {
  if (typeof globalThis.DOMMatrix === "undefined") {
    globalThis.DOMMatrix = class DOMMatrix {} as unknown as typeof DOMMatrix;
  }
});
import { LayoutModeProvider } from "../context/LayoutModeContext";
import { LAYOUT_MODE_KEY } from "./layoutModeStorage";
import Sidebar from "./Sidebar";
import styles from "./Sidebar.module.less";

const mocks = vi.hoisted(() => ({ menus: null as MenuConfig | null }));
vi.mock("../hooks/useClientMenus", () => ({
  useClientMenus: () => mocks.menus,
}));
vi.mock("../api/modules/preferences", () => ({
  preferencesApi: {
    get: async () => ({ sidebar_nav: null, onboarding_completed: true }),
  },
}));

beforeEach(() => {
  mocks.menus = null;
});

vi.mock("../components/AvatarDropdown", () => ({
  default: () => null,
}));
vi.mock("../components/AppVersionBadge", () => ({
  default: () => null,
}));
vi.mock("../components/CurrentVersionBadge", () => ({
  default: () => null,
}));
vi.mock("../hooks/useUpdateStatus", () => ({
  useUpdateStatus: () => ({ hasUpdate: false }),
}));
vi.mock("../hooks/useServerCapabilities", () => ({
  useServerCapabilities: () => ({ mobileEnabled: false, loading: false }),
}));

function renderSidebar(opts: {
  collapsed: boolean;
  onToggle?: () => void;
  isMobile?: boolean;
  user?: OctopUser;
}) {
  return render(
    <CurrentUserProvider user={opts.user ?? null} setUser={() => undefined}>
      <LayoutModeProvider>
        <MemoryRouter initialEntries={["/chat"]}>
          <Sidebar
            selectedKey="chat"
            collapsed={opts.collapsed}
            onToggle={opts.onToggle ?? (() => undefined)}
            isMobile={opts.isMobile ?? false}
          />
        </MemoryRouter>
      </LayoutModeProvider>
    </CurrentUserProvider>,
  );
}

describe("PC client menu audience", () => {
  beforeEach(() => {
    localStorage.setItem(LAYOUT_MODE_KEY, "classic");
    localStorage.removeItem("octop:sidebar-nav-groups");
    const surface = {
      menu_visible: true,
      groups: [],
      items: [
        {
          key: "tasks",
          name: "",
          name_en: "",
          icon: "",
          enabled: false,
          group: null,
        },
        {
          key: "chat",
          name: "自定义聊天",
          name_en: "Custom chat",
          icon: "folder",
          enabled: true,
          group: null,
        },
      ],
    };
    mocks.menus = { pc: surface, h5: surface };
  });

  it("keeps the administrator's built-in labels, order and hidden client entries", async () => {
    renderSidebar({
      collapsed: false,
      user: {
        id: 1,
        username: "operator",
        role: "admin",
        permissions: [],
      } as OctopUser,
    });
    const chat = await screen.findByRole("button", { name: /^nav.assistant/ });
    const tasks = screen.getByRole("button", { name: "nav.tasks" });
    expect(
      chat.compareDocumentPosition(tasks) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "clientMenus.title" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("自定义聊天")).not.toBeInTheDocument();
  });

  it("continues applying published PC menus to non-administrators", async () => {
    renderSidebar({
      collapsed: false,
      user: {
        id: 2,
        username: "admin",
        role: "user",
        permissions: ["tasks", "client_menus_manage"],
      } as OctopUser,
    });
    expect(
      await screen.findByRole("button", { name: /^自定义聊天/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "nav.tasks" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "clientMenus.title" }),
    ).toBeInTheDocument();
  });

  it.each([false, true])(
    "renders external web menu links when collapsed=%s",
    async (collapsed) => {
      mocks.menus!.pc.items.push({
        key: "web_12345678",
        type: "web",
        name: "新闻工具",
        name_en: "News tools",
        icon: "globe",
        enabled: true,
        group: null,
        url: "https://tools.example/",
        open_mode: "new_tab",
      });
      renderSidebar({
        collapsed,
        user: {
          id: 2,
          username: "reader",
          role: "user",
          permissions: [],
        } as unknown as OctopUser,
      });
      const link = await screen.findByRole("link", { name: "新闻工具" });
      expect(link).toHaveAttribute("href", "https://tools.example/");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
      expect(link).toHaveAttribute("target", "_blank");
    },
  );
});

/**
 * Desktop fold control sits in the brand row, to the right of the version
 * and against the rail's right edge.
 */
describe("nav rail fold control", () => {
  beforeEach(() => {
    localStorage.removeItem(LAYOUT_MODE_KEY);
  });

  it("places the fold button at the end of the brand row", async () => {
    const onNavFold = vi.fn();
    const { container } = render(
      <LayoutModeProvider>
        <MemoryRouter initialEntries={["/chat"]}>
          <Sidebar
            selectedKey="chat"
            collapsed={false}
            onToggle={() => undefined}
            onNavFold={onNavFold}
            isMobile={false}
          />
        </MemoryRouter>
      </LayoutModeProvider>,
    );
    const button = screen.getByRole("button", { name: "收起导航栏" });
    const row = container.querySelector(`.${styles.brandRow}`);
    expect(row?.lastElementChild).toBe(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(button.querySelector("svg")?.getAttribute("class")).toContain(
      "panel-left-close",
    );

    await userEvent.setup().click(button);
    expect(onNavFold).toHaveBeenCalledTimes(1);
  });

  it("does not cover the mark when the rail is collapsed", () => {
    renderSidebar({ collapsed: true });
    expect(
      screen.queryByRole("button", { name: /收起导航栏|展开导航栏/ }),
    ).not.toBeInTheDocument();
  });

  it("leaves room for the traffic lights", () => {
    const { container } = renderSidebar({ collapsed: true });
    const rail = container.querySelector<HTMLElement>(`.${styles.navRail}`)!;
    expect(rail.style.minWidth).toContain(
      "var(--window-controls-inset-start, 0px)",
    );
    expect(rail.style.paddingLeft).toBe("");
    expect(
      container.querySelector(`.${styles.brandMarkCollapsed}`),
    ).toBeTruthy();
  });

  it("keeps the mobile close control in its drawer header", async () => {
    const onToggle = vi.fn();
    renderSidebar({ collapsed: false, isMobile: true, onToggle });
    expect(
      screen.queryByRole("button", { name: /收起导航栏|展开导航栏/ }),
    ).not.toBeInTheDocument();

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "nav.collapseSidebar" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});

describe("对话行上的会话开关", () => {
  beforeEach(() => {
    localStorage.setItem(LAYOUT_MODE_KEY, "classic");
    localStorage.setItem("octop:chat-sidebar:open", "false");
  });

  it("用左右箭头按钮展开或收起对话历史", async () => {
    renderSidebar({ collapsed: false });
    const toggle = screen.getByRole("button", {
      name: /展开对话历史|收起对话历史/,
    });
    const wasOpen = toggle.getAttribute("aria-expanded") === "true";
    await userEvent.setup().click(toggle);
    expect(
      screen.getByRole("button", {
        name: wasOpen ? "展开对话历史" : "收起对话历史",
      }),
    ).toHaveAttribute("aria-expanded", wasOpen ? "false" : "true");
  });
});
