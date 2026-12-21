import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { projectPlansApi } from "../../../api/modules/projectPlans";
import PlanChangeCard from "./PlanChangeCard";
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("../../../api/modules/projects", () => ({
  projectsApi: {
    members: async () => [{ user_id: 2, username: "bob", role: "editor" }],
  },
}));
vi.mock("../../../api/modules/projectPlans", () => ({
  projectPlansApi: { preview: vi.fn(), confirm: vi.fn(), cancel: vi.fn() },
}));
const change = { project_id: "P01", change_id: "A".repeat(26) };
const preview = {
  ...change,
  project_name: "News",
  before: null,
  after: {
    title: "Proof",
    assignee_id: 2,
    description: "",
    status: "todo" as const,
    due_date: null,
  },
  stale: false,
};
function show() {
  render(
    <MemoryRouter>
      <PlanChangeCard change={change} />
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(projectPlansApi.preview).mockResolvedValue(preview);
});
it("loads a private preview and only publishes on click", async () => {
  show();
  expect(await screen.findByText("bob")).toBeVisible();
  expect(projectPlansApi.confirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("projectPlanning.apply"));
  expect(projectPlansApi.confirm).toHaveBeenCalledWith(change);
  expect(await screen.findByText(/projectPlanning.published/)).toBeVisible();
  expect(screen.getByRole("link")).toHaveAttribute("href", "/projects/P01");
});
it("shows changed fields and allows stale suggestions to be discarded only", async () => {
  vi.mocked(projectPlansApi.preview).mockResolvedValue({
    ...preview,
    before: {
      ...preview.after,
      id: "p",
      project_id: "P01",
      creator_name: "owner",
      creator_user_id: 1,
      version: 2,
      created_at: 1,
      updated_at: 2,
      can_edit: true,
      status: "done",
    },
    stale: true,
  });
  show();
  expect(await screen.findByText("projectPlanning.status.done")).toBeVisible();
  expect(screen.getByText("projectPlanning.status.todo")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "projectPlanning.apply" }),
  ).toBeDisabled();
  fireEvent.click(screen.getByText("projectPlanning.discard"));
  expect(await screen.findByText(/projectPlanning.discarded/)).toBeVisible();
  expect(projectPlansApi.cancel).toHaveBeenCalledWith(change);
  expect(projectPlansApi.confirm).not.toHaveBeenCalled();
});
