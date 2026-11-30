import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MenuConfig, MenuSurface } from "../../api/modules/clientMenus";
import ClientWebPage from ".";

const mocks = vi.hoisted(() => ({
  config: null as MenuConfig | null,
  embedded: false,
  loading: false,
  error: false,
  authenticated: true,
}));
vi.mock("../../hooks/useClientMenus", () => ({
  useClientMenuPublication: () => mocks,
}));
vi.mock("../../api/embeddedSession", () => ({
  isDyxzEmbedded: () => mocks.embedded,
}));
vi.mock("../../hooks/useCurrentUser", () => ({
  useCurrentUser: () =>
    mocks.authenticated ? { id: 1, role: "user", permissions: [] } : null,
}));

function surface(url: string): MenuSurface {
  return {
    menu_visible: true,
    groups: [],
    items: [
      {
        key: "web_12345678",
        type: "web",
        name: "新闻工具",
        name_en: "News tools",
        icon: "globe",
        enabled: true,
        group: null,
        url,
        open_mode: "embed",
      },
    ],
  };
}
function mount(
  path = "/client-pages/web_12345678?url=https://unpublished.example/",
) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/client-pages/:menuId" element={<ClientWebPage />} />
      </Routes>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  mocks.config = {
    pc: surface("https://tools.example/app#/news"),
    h5: surface("https://mobile.example/app"),
  };
  mocks.embedded = false;
  mocks.authenticated = true;
  mocks.error = false;
  mocks.loading = false;
});

describe("published web menu pages", () => {
  it("uses the published URL rather than query input, and refreshes the frame", () => {
    mount();
    const frame = screen.getByTitle("新闻工具");
    expect(frame).toHaveAttribute("src", "https://tools.example/app#/news");
    expect(frame).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-top-navigation");
    fireEvent.click(
      screen.getByRole("button", { name: "clientMenus.refreshPage" }),
    );
    expect(screen.getByTitle("新闻工具")).not.toBe(frame);
    expect(
      screen.getByRole("link", { name: "clientMenus.newTabMode" }),
    ).toHaveAttribute("rel", "noopener noreferrer");
  });
  it("uses the separate H5 publication", () => {
    mocks.embedded = true;
    mount();
    expect(screen.getByTitle("新闻工具")).toHaveAttribute(
      "src",
      "https://mobile.example/app",
    );
  });
  it.each(["disabled", "deleted", "group", "hidden-h5", "unsafe-url", "guest"])(
    "blocks %s web menus",
    (kind) => {
      const pc = mocks.config!.pc;
      if (kind === "disabled") pc.items[0].enabled = false;
      if (kind === "deleted") pc.items = [];
      if (kind === "group") pc.items[0].group = "settings";
      if (kind === "hidden-h5") {
        mocks.embedded = true;
        mocks.config!.h5.menu_visible = false;
      }
      if (kind === "unsafe-url") pc.items[0].url = "javascript:alert(1)";
      if (kind === "guest") mocks.authenticated = false;
      const { container } = mount();
      expect(container.querySelector("iframe")).toBeNull();
      expect(
        screen.getByText("clientMenus.webUnavailable"),
      ).toBeInTheDocument();
    },
  );
  it("does not embed a destination configured for a new window", () => {
    mocks.config!.pc.items[0].open_mode = "new_tab";
    const { container } = mount();
    expect(container.querySelector("iframe")).toBeNull();
    expect(screen.getByText("clientMenus.openExternally")).toBeInTheDocument();
  });
  it("allows retrying an initial publication load failure", () => {
    mocks.config = null;
    mocks.error = true;
    const refresh = vi.fn();
    window.addEventListener("octop:client-menus-changed", refresh);
    mount();
    fireEvent.click(screen.getByRole("button", { name: "common.retry" }));
    expect(refresh).toHaveBeenCalledOnce();
    window.removeEventListener("octop:client-menus-changed", refresh);
  });
});
