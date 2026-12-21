import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import ProjectsPage from "./index";

const update = vi.hoisted(() => vi.fn());
const archive = vi.hoisted(() => vi.fn());
const pins = new Set<string>();
const pin = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("../../api/modules/projects", () => ({
  projectsApi: { update, pin, archive },
}));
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
    refresh,
    agents: ["Alpha", "Beta", "Done"].map((name) => ({
      agent_id: name,
      kind: "project",
      archived: name === "Done",
      project_pin: pins.has(account.id + name) ? "pinned" : null,
      name,
      state: "running",
    })),
  }),
}));
it("renames from the project menu without overwriting configuration", async () => {
  render(
    <MemoryRouter>
      <ProjectsPage />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "projects.more Alpha" }));
  fireEvent.click(await screen.findByText("projects.rename"));
  fireEvent.change(await screen.findByLabelText("projects.name"), {
    target: { value: "  Example  " },
  });
  fireEvent.click(screen.getByRole("button", { name: "common.save" }));
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith("Alpha", { name: "Example" }),
  );
  await waitFor(() => expect(refresh).toHaveBeenCalled());
});
it("keeps pinned projects first for the current user only", async () => {
  pin.mockImplementation((id: string, value: boolean) => {
    if (value) pins.add(account.id + id);
    else pins.delete(account.id + id);
  });
  const page = () => (
    <MemoryRouter>
      <ProjectsPage />
    </MemoryRouter>
  );
  const view = render(page());
  fireEvent.click(screen.getByRole("button", { name: "projects.pin Beta" }));
  await waitFor(() => expect(pin).toHaveBeenCalledWith("Beta", true));
  view.rerender(page());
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
  await waitFor(() => expect(pin).toHaveBeenCalledWith("Beta", false));
  view.rerender(page());
  expect(order()).toEqual(["Alpha", "Beta"]);
});

it("separates archived projects and confirms restore", async () => {
  render(
    <MemoryRouter>
      <ProjectsPage />
    </MemoryRouter>,
  );
  expect(screen.queryByText("Done")).toBeNull();
  fireEvent.click(screen.getByText("projects.archived (1)"));
  expect(screen.queryByText("Alpha")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "projects.more Done" }));
  fireEvent.click(await screen.findByText("projects.restore"));
  expect(screen.queryByText("projects.delete")).toBeNull();
  await waitFor(() =>
    expect(screen.getByText("projects.restoreConfirm")).toBeVisible(),
  );
  fireEvent.click(screen.getByRole("button", { name: "projects.restore" }));
  await waitFor(() => expect(archive).toHaveBeenCalledWith("Done", false));
});
