import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import ProjectsPage from "./index";

const account = vi.hoisted(() => ({ id: 91, role: "admin" }));
vi.mock("../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => account,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("../../layouts/PageShell", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock("./ProjectTemplates", () => ({ default: () => null }));
vi.mock("./ProjectForm", () => ({ default: () => null }));
vi.mock("./ProjectWorkbench", () => ({ default: () => null }));
vi.mock("../../context/AgentContext", () => ({
  useAgent: () => ({
    agents: ["Alpha", "Beta"].map((name) => ({
      agent_id: name,
      kind: "project",
      name,
      state: "running",
    })),
  }),
}));
it("keeps pinned projects first for the current user only", () => {
  const page = () => (
    <MemoryRouter>
      <ProjectsPage />
    </MemoryRouter>
  );
  const view = render(page());
  fireEvent.click(screen.getByRole("button", { name: "projects.pin Beta" }));
  const order = () =>
    screen
      .getAllByRole("link", { name: /Alpha|Beta/ })
      .map((link) => link.textContent);
  expect(order()).toEqual(["Beta", "Alpha"]);
  fireEvent.click(screen.getByRole("button", { name: "projects.pinnedOnly" }));
  expect(order()).toEqual(["Beta"]);
  account.id = 92;
  view.rerender(page());
  expect(order()).toEqual(["Alpha", "Beta"]);
  account.id = 91;
  view.rerender(page());
  expect(order()).toEqual(["Beta", "Alpha"]);
  fireEvent.click(screen.getByRole("button", { name: "projects.unpin Beta" }));
  expect(order()).toEqual(["Alpha", "Beta"]);
  localStorage.removeItem("octop.projects.pinned.91");
});
