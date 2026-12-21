import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  projectPlansApi,
  type ProjectPlan,
} from "../../api/modules/projectPlans";
import ProjectPlanning from "./ProjectPlanning";

vi.mock("../../api/modules/projects", () => ({
  projectsApi: {
    members: async () => [
      { user_id: 2, username: "bob", role: "editor" },
      { user_id: 3, username: "eve", role: "viewer" },
    ],
  },
}));
vi.mock("../../api/modules/discussions", () => ({
  discussions: () => ({
    list: async () => ({
      writable: false,
      comments: [],
      members: [],
      paragraphs: [],
    }),
  }),
}));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});

vi.mock("../../api/modules/projectPlans", () => ({
  projectPlansApi: {
    list: vi.fn(),
    activities: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  },
}));
vi.mock("../../hooks/useServerTimezone", () => ({
  useServerTimezone: () => "Asia/Shanghai",
}));

const plan: ProjectPlan = {
  id: "p1",
  project_id: "project1",
  title: "Acceptance checks",
  description: "Review findings",
  status: "todo",
  due_date: "2026-12-20",
  version: 1,
  creator_user_id: 1,
  creator_name: "Alice",
  can_edit: true,
  created_at: 1796810000,
  updated_at: 1796810000,
};

describe("ProjectPlanning", () => {
  it("shows the assigned project member and excludes viewers from assignment", async () => {
    vi.mocked(projectPlansApi.list).mockResolvedValueOnce({
      items: [{ ...plan, assignee_id: 2 }],
      total: 1,
    });
    render(<ProjectPlanning projectId="project1" />);
    expect(
      await screen.findByText("projectPlanning.assignee · bob"),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "common.edit" }));
    fireEvent.mouseDown(
      within(await screen.findByRole("dialog")).getByLabelText(
        "projectPlanning.assignee",
      ),
    );
    expect((await screen.findAllByText("bob")).length).toBeGreaterThan(0);
    expect(screen.queryByText("eve")).toBeNull();
  });
  it("opens comments scoped to the chosen plan", async () => {
    render(<ProjectPlanning projectId="project1" />);
    fireEvent.click(
      await screen.findByRole("button", { name: "discussion.plan" }),
    );
    expect(
      await within(screen.getByRole("listitem")).findByText("discussion.empty"),
    ).toBeVisible();
  });
  const getComputedStyle = window.getComputedStyle;
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, "getComputedStyle").mockImplementation((element) =>
      getComputedStyle(element),
    );
    vi.mocked(projectPlansApi.list).mockResolvedValue({
      items: [plan],
      total: 1,
    });
    vi.mocked(projectPlansApi.activities).mockResolvedValue({
      items: [],
      total: 0,
    });
  });
  afterEach(() => vi.mocked(window.getComputedStyle).mockRestore());

  it("creates a real plan with a calendar date and validates the title", async () => {
    const user = userEvent.setup();
    vi.mocked(projectPlansApi.create).mockResolvedValue(plan);
    render(<ProjectPlanning projectId="project1" />);
    await screen.findByText(plan.title);
    await user.click(
      screen.getByRole("button", { name: "projectPlanning.create" }),
    );
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "common.save" }),
    );
    expect(
      await within(dialog).findByText("projects.nameRequired"),
    ).toBeVisible();
    expect(projectPlansApi.create).not.toHaveBeenCalled();
    await user.type(
      within(dialog).getByLabelText("projectPlanning.itemTitle"),
      "Release checklist",
    );
    fireEvent.change(within(dialog).getByLabelText("projectPlanning.dueDate"), {
      target: { value: "2026-12-25" },
    });
    await user.click(
      within(dialog).getByRole("button", { name: "common.save" }),
    );
    await waitFor(() =>
      expect(projectPlansApi.create).toHaveBeenCalledWith("project1", {
        title: "Release checklist",
        assignee_id: null,
        description: "",
        status: "todo",
        due_date: "2026-12-25",
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("preserves edits after a failed save and submits the original version", async () => {
    const user = userEvent.setup();
    vi.mocked(projectPlansApi.update).mockRejectedValue(
      new Error("Changed elsewhere"),
    );
    render(<ProjectPlanning projectId="project1" />);
    await screen.findByText(plan.title);
    await user.click(screen.getByRole("button", { name: "common.edit" }));
    const dialog = screen.getByRole("dialog");
    const title = within(dialog).getByLabelText("projectPlanning.itemTitle");
    await user.clear(title);
    await user.type(title, "My draft");
    await user.click(
      within(dialog).getByRole("button", { name: "common.save" }),
    );
    await within(dialog).findByText("projectPlanning.saveHint");
    expect(title).toHaveValue("My draft");
    expect(projectPlansApi.update).toHaveBeenCalledWith(
      "project1",
      plan,
      expect.objectContaining({ title: "My draft" }),
    );
  });

  it("hides edits for read-only plans and loads the activity tab", async () => {
    const user = userEvent.setup();
    vi.mocked(projectPlansApi.list).mockResolvedValue({
      items: [{ ...plan, can_edit: false }],
      total: 1,
    });
    render(<ProjectPlanning projectId="project1" />);
    await screen.findByText(plan.title);
    expect(
      screen.queryByRole("button", { name: "common.edit" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "common.delete" }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("tab", { name: "projectPlanning.activity" }),
    );
    await screen.findByText("projectPlanning.noActivity");
    expect(projectPlansApi.activities).toHaveBeenCalledWith(
      "project1",
      1,
      expect.any(AbortSignal),
    );
  });

  it("ignores a previous project's delayed response", async () => {
    let resolveOld!: (value: { items: ProjectPlan[]; total: number }) => void;
    vi.mocked(projectPlansApi.list).mockImplementation((id) =>
      id === "project1"
        ? new Promise((resolve) => {
            resolveOld = resolve;
          })
        : Promise.resolve({
            items: [{ ...plan, id: "p2", title: "Current plan" }],
            total: 1,
          }),
    );
    const { rerender } = render(<ProjectPlanning projectId="project1" />);
    rerender(<ProjectPlanning projectId="project2" />);
    await screen.findByText("Current plan");
    resolveOld({ items: [plan], total: 1 });
    await waitFor(() =>
      expect(screen.queryByText(plan.title)).not.toBeInTheDocument(),
    );
  });

  it("refreshes an embedded activity pane when it becomes active again", async () => {
    const { rerender } = render(
      <ProjectPlanning projectId="project1" view="activity" active={false} />,
    );
    expect(projectPlansApi.activities).not.toHaveBeenCalled();
    rerender(<ProjectPlanning projectId="project1" view="activity" active />);
    await screen.findByText("projectPlanning.noActivity");
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    rerender(
      <ProjectPlanning projectId="project1" view="activity" active={false} />,
    );
    rerender(<ProjectPlanning projectId="project1" view="activity" active />);
    await waitFor(() =>
      expect(projectPlansApi.activities).toHaveBeenCalledTimes(2),
    );
  });
});
