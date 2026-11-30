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
