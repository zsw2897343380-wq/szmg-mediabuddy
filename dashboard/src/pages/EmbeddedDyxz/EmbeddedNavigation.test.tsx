import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import type { MenuSurface } from "../../api/modules/clientMenus";
import EmbeddedNavigation from "./EmbeddedNavigation";

vi.mock("../../hooks/useServerCapabilities", () => ({
  useServerCapabilities: () => ({ mobileEnabled: false }),
}));

const config: MenuSurface = {
  menu_visible: true,
  groups: [],
  items: [
    {
      key: "web_12345678",
      type: "web",
      name: "外部网页",
      name_en: "External",
      enabled: true,
      icon: "globe",
      group: null,
      url: "https://tools.example/",
      open_mode: "new_tab",
    },
    {
      key: "web_abcdefgh",
      type: "web",
      name: "嵌入网页",
      name_en: "Embedded",
      enabled: true,
      icon: "globe",
      group: null,
      url: "https://mobile.example/",
      open_mode: "embed",
    },
  ],
};

it("renders real external links and keeps embedded destinations inside the H5 router", () => {
  const onNavigate = vi.fn();
  render(
    <MemoryRouter basename="/embed/dyxz" initialEntries={["/embed/dyxz/"]}>
      <EmbeddedNavigation
        user={null}
        config={config}
        disabled={false}
        onNavigate={onNavigate}
      />
    </MemoryRouter>,
  );
  const link = screen.getByRole("link", { name: "外部网页" });
  expect(link).toHaveAttribute("href", "https://tools.example/");
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
  fireEvent.click(screen.getByRole("button", { name: "嵌入网页" }));
  expect(onNavigate).toHaveBeenCalledWith("/client-pages/web_abcdefgh");
});

it("prevents opening external pages while the H5 navigation is disabled", () => {
  render(
    <MemoryRouter>
      <EmbeddedNavigation
        user={null}
        config={config}
        disabled
        onNavigate={vi.fn()}
      />
    </MemoryRouter>,
  );
  const link = screen.getByRole("link", { name: "外部网页" });
  expect(link).toHaveAttribute("aria-disabled", "true");
  expect(fireEvent.click(link)).toBe(false);
});

it("groups published H5 catalogs without exposing desktop management to a guest", () => {
  const onNavigate = vi.fn();
  const surface = {
    menu_visible: true,
    groups: [
      { id: "c_capabilities", enabled: true, name: "工具", name_en: "Tools" },
    ],
    items: ["experts", "skills", "connectors"].map((key) => ({
      key,
      enabled: true,
      name: key,
      name_en: key,
      icon: "",
      group: "c_capabilities",
    })),
  };
  const user = {
    id: 1,
    role: "user" as const,
    username: "h5_guest",
    locale: "zh",
    display_name: null,
    permissions: [],
  };
  const { rerender } = render(
    <MemoryRouter>
      <EmbeddedNavigation
        user={user}
        config={surface}
        disabled={false}
        onNavigate={onNavigate}
      />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "工具" }));
  expect(onNavigate).toHaveBeenCalledWith("/experts");
  expect(screen.queryByRole("button", { name: "skills" })).toBeNull();
  expect(screen.queryByRole("button", { name: "connectors" })).toBeNull();
  surface.items[0].enabled = false;
  surface.items[1].enabled = false;
  rerender(
    <MemoryRouter>
      <EmbeddedNavigation
        user={user}
        config={surface}
        disabled={false}
        onNavigate={onNavigate}
      />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "工具" }));
  expect(onNavigate).toHaveBeenLastCalledWith("/connectors");
  surface.groups[0].enabled = false;
  rerender(
    <MemoryRouter>
      <EmbeddedNavigation
        user={user}
        config={surface}
        disabled={false}
        onNavigate={onNavigate}
      />
    </MemoryRouter>,
  );
  expect(screen.queryByRole("button", { name: "工具" })).toBeNull();
});
