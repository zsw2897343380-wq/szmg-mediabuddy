import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OctopAgent } from "../../context/AgentContext";
import { readReference } from "../../utils/mediaReference";
const events = vi.hoisted(() => ({
  list: vi
    .fn()
    .mockResolvedValue({ items: [], total: 0, unread: 0, can_audit: false }),
  read: vi.fn(),
}));
vi.mock("../../api/modules/projectEvents", async (original) => ({
  ...(await original<typeof import("../../api/modules/projectEvents")>()),
  projectEvents: events,
}));
const discussionMocks = vi.hoisted(() => ({
  previews: vi.fn(),
  list: vi.fn(),
  post: vi.fn(),
}));
vi.mock("../../api/modules/discussions", () => ({
  commentPreviews: discussionMocks.previews,
  discussions: () => discussionMocks,
}));
const sources = vi.hoisted(() => ({ list: vi.fn(), document: vi.fn() }));
const linked = vi.hoisted(() => ({
  list: vi.fn(),
  bind: vi.fn(),
  unbind: vi.fn(),
  reference: vi.fn(),
  download: vi.fn(),
}));
vi.mock("../../api/modules/projectLibrary", () => ({
  projectLibraryApi: linked,
}));
vi.mock("../../utils/saveBlobAsFile", () => ({ saveBlobAsFile: vi.fn() }));
vi.mock("../../api/modules/library", () => ({
  libraryApi: { list: sources.list },
}));
vi.mock("../../api/modules/referenceSources", () => ({
  referenceSources: { document: sources.document },
}));
import ProjectWorkbench from "./ProjectWorkbench";

vi.mock("../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ id: 91, username: "owner" }),
}));
vi.mock("../../api/modules/projects", () => ({
  projectsApi: {
    candidates: async () => [{ username: "bob", display_name: "Bob Lee" }],
    members: async () => [],
    applications: async () => [
      {
        username: "pending-peer",
        user_id: 5,
        role: "editor",
        requested_at: 1730828182,
        invitation_id: "invite1",
      },
    ],
  },
}));
vi.mock("../../hooks/useIsMobile", () => ({ useIsMobile: () => false }));
vi.mock("./ProjectPlanning", () => ({
  default: ({ view }: { view: string }) => <div>{view} content</div>,
}));
vi.mock("./ProjectGuide", () => ({
  default: ({ projectId }: { projectId: string }) => (
    <div>guide:{projectId}</div>
  ),
}));
vi.mock("../Agent/Workspace/components/WorkspaceDrawer", () => ({
  default: ({ agentId }: { agentId: string }) => <div>workspace:{agentId}</div>,
}));

const project = {
  agent_id: "project-one",
  name: "Editorial project",
  state: "running",
  config: { project_template_id: "getting-started" },
  system_prompt: "Keep source notes",
  mcp_servers: [],
  knowledge_base_ids: [],
  skill_package_ids: [],
} as unknown as OctopAgent;
const configure = vi.fn();
const create = vi.fn();
function mount(
  overrides: Partial<React.ComponentProps<typeof ProjectWorkbench>> = {},
) {
  return render(
    <MemoryRouter>
      <ProjectWorkbench
        project={project}
        canManage
        busy={false}
        tasks={<div>task list</div>}
        runtime={<div>runtime</div>}
        management={null}
        onConfigure={configure}
        onNewTask={create}
        {...overrides}
      />
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  events.list.mockResolvedValue({
    items: [],
    total: 0,
    unread: 0,
    can_audit: false,
  });
  discussionMocks.previews.mockResolvedValue([]);
  linked.list.mockResolvedValue({ items: [], can_manage: false });
  create.mockResolvedValue(true);
});

describe("ProjectWorkbench", () => {
  const folder = { id: "folder", name: "Shared folder", kind: "folder" };
  const file = { id: "doc", name: "Brief.md", kind: "file" };
  it("opens a targeted comment and marks only that reminder read", async () => {
    const user = userEvent.setup();
    events.list.mockResolvedValue({
      items: [
        {
          event_id: "notice",
          actor: "Reviewer",
          category: "comment",
          target: project.agent_id,
          action: "reply",
          comment_id: "thread",
          direct: true,
          unread: true,
          created_at: 1700000000,
        },
      ],
      total: 1,
      unread: 1,
      can_audit: false,
    });
    discussionMocks.list.mockResolvedValue({
      comments: [
        {
          comment_id: "thread",
          author: "Reviewer",
          body: "Check the final date",
          mentions: [],
          created_at: 1700000000,
        },
      ],
      members: [],
      writable: false,
    });
    mount();
    await user.click(await screen.findByText("projectEvents.mine"));
    await user.click(await screen.findByText("Reviewer"));
    expect(events.read).toHaveBeenCalledWith(project.agent_id, "notice");
    expect(await screen.findByText("Check the final date")).toBeVisible();
  });
  it("marks all notifications for the current project read", async () => {
    const user = userEvent.setup();
    events.list.mockResolvedValue({
      items: [],
      total: 0,
      unread: 2,
      can_audit: false,
    });
    mount();
    await user.click(await screen.findByText("projectEvents.readAll"));
    expect(events.read).toHaveBeenCalledWith(project.agent_id, undefined);
  });
  it("shows audit metadata only in the manager view", async () => {
    const user = userEvent.setup();
    events.list.mockImplementation(async (_pid, view) => ({
      items: [
        {
          event_id: "audit-entry",
          actor: "Alex",
          category: "config",
          target: "project",
          action: "configure",
          label: view === "audit" ? "default_model" : "",
          created_at: 1700000000,
        },
      ],
      total: 1,
      unread: 0,
      can_audit: true,
    }));
    mount();
    const audit = await screen.findByText("projectEvents.audit");
    expect(screen.queryByText("audit-entry")).toBeNull();
    await user.click(audit);
    expect(await screen.findByText("audit-entry")).toBeVisible();
    expect(screen.getByText(/default_model/)).toBeVisible();
  });
  it("renders the project timeline with actor and category", async () => {
    events.list.mockResolvedValue({
      items: [
        {
          event_id: "e1",
          actor: "Alice",
          category: "file",
          action: "upload",
          label: "Draft.txt",
          created_at: 1700000000,
        },
      ],
      total: 1,
      unread: 0,
      can_audit: false,
    });
    mount();
    expect(await screen.findByText(/Draft.txt/)).toBeVisible();
    expect(screen.getByText("Alice")).toBeVisible();
    expect(screen.queryByText("projectEvents.audit")).toBeNull();
  });
  it("replies to a plan comment from the default activity view", async () => {
    const user = userEvent.setup();
    discussionMocks.previews.mockResolvedValue([
      {
        comment_id: "root",
        plan_id: "plan",
        plan_title: "April issue",
        author: "Editor",
        created_at: 1700000000,
        preview: "Fact check",
        total: 1,
      },
    ]);
    discussionMocks.list.mockResolvedValue({
      writable: true,
      members: [],
      paragraphs: [],
      comments: [
        {
          comment_id: "root",
          author: "Editor",
          body: "Fact check",
          mentions: [],
          created_at: 1700000000,
        },
      ],
    });
    mount();
    expect(await screen.findByText("April issue")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "discussion.reply" }));
    await user.type(
      await screen.findByRole("textbox", { name: "discussion.reply" }),
      "done",
    );
    await user.click(screen.getByRole("button", { name: "discussion.reply" }));
    await waitFor(() =>
      expect(discussionMocks.post).toHaveBeenCalledWith(
        "done",
        [],
        undefined,
        "root",
        undefined,
      ),
    );
  });
  it("filters shared assets by ownership and name", async () => {
    linked.list.mockResolvedValue({
      items: [
        file,
        { ...file, id: "a", name: "Final.md", project_owned: true },
      ],
      can_manage: false,
    });
    const user = userEvent.setup();
    mount();
    await user.click(
      screen.getByRole("tab", { name: "projectWorkbench.assets" }),
    );
    await screen.findByText("Final.md");
    await user.click(
      screen.getByRole("button", { name: /sharedAssets.owned/ }),
    );
    expect(screen.queryByText("Brief.md")).toBeNull();
    await user.type(screen.getByLabelText("sharedAssets.search"), "zzz");
    expect(screen.getByText("sharedAssets.noMatch")).toBeVisible();
    await user.click(screen.getByText("sharedAssets.reset"));
    expect(screen.getByText("Brief.md")).toBeVisible();
  });
  it("shows archived managers the read-only workbench", async () => {
    mount({
      project: { ...project, archived: true, project_role: "owner" },
      canManage: false,
    });
    expect(await screen.findByText("projects.archiveHint")).toBeVisible();
    expect(screen.queryByLabelText("projectWorkbench.taskPrompt")).toBeNull();
    expect(screen.queryByText("projectWorkbench.allSettings")).toBeNull();
  });
  it("lets viewers browse linked folders and download but not manage or attach", async () => {
    linked.list
      .mockResolvedValueOnce({ items: [folder], can_manage: false })
      .mockResolvedValueOnce({ items: [file], can_manage: false });
    const user = userEvent.setup();
    mount({
      project: { ...project, project_role: "viewer" },
      canManage: false,
    });
    await user.click(
      screen.getByRole("tab", { name: "projectWorkbench.assets" }),
    );
    await user.click(await screen.findByRole("button", { name: folder.name }));
    await screen.findByText(file.name);
    expect(linked.list).toHaveBeenLastCalledWith(
      project.agent_id,
      folder.id,
      expect.any(AbortSignal),
    );
    expect(screen.queryByText("projectLibrary.choose")).toBeNull();
    expect(screen.queryByText("projectLibrary.unbind")).toBeNull();
    expect(screen.queryByText("library.addToChat")).toBeNull();
    await user.click(screen.getByText("library.download"));
    expect(linked.download).toHaveBeenCalledWith(project.agent_id, file.id);
  });
  it("lets editors add shared file content without granting private workspace access", async () => {
    linked.list.mockResolvedValue({ items: [file], can_manage: false });
    linked.reference.mockResolvedValue({
      title: file.name,
      content: "Shared brief",
      truncated: false,
    });
    const user = userEvent.setup();
    mount({
      project: { ...project, project_role: "editor" },
      canManage: false,
    });
    await user.click(
      screen.getByRole("tab", { name: "projectWorkbench.assets" }),
    );
    await user.click(await screen.findByText("library.addToChat"));
    expect(screen.queryByText("projectWorkbench.manageFiles")).toBeNull();
    expect(screen.queryByText("projectLibrary.choose")).toBeNull();
    expect(sources.document).not.toHaveBeenCalled();
    await user.type(
      screen.getByLabelText("projectWorkbench.taskPrompt"),
      "Review",
    );
    await user.click(screen.getByRole("button", { name: "projects.newTask" }));
    expect(readReference(create.mock.calls[0][0])).toMatchObject({
      prompt: "Review",
      snapshots: [
        {
          kind: "project",
          sourceId: "project-library:project-one:doc",
          title: file.name,
          fields: { "mediaReference.content": "Shared brief" },
        },
      ],
    });
  });
  it("allows project admins to link their own folders and unlink roots", async () => {
    linked.list
      .mockResolvedValueOnce({ items: [], can_manage: true })
      .mockResolvedValueOnce({ items: [folder], can_manage: true });
    sources.list.mockResolvedValue({
      items: [
        { ...folder, can_manage: true },
        { ...file, can_manage: false },
      ],
      total: 2,
    });
    const user = userEvent.setup();
    mount({ project: { ...project, project_role: "admin" }, canManage: false });
    await user.click(
      screen.getByRole("tab", { name: "projectWorkbench.assets" }),
    );
    await user.click(await screen.findByText("projectLibrary.choose"));
    await user.click(await screen.findByText("projectLibrary.bind"));
    await user.click(await screen.findByRole("button", { name: "OK" }));
    expect(linked.bind).toHaveBeenCalledWith(project.agent_id, folder.id);
    await user.click(await screen.findByText("projectLibrary.unbind"));
    await user.click(await screen.findByRole("button", { name: "OK" }));
    expect(linked.unbind).toHaveBeenCalledWith(project.agent_id, folder.id);
  });
  it("keeps a task draft while switching the four workspace tabs", async () => {
    const user = userEvent.setup();
    mount();
    expect(
      screen.getByRole("tab", { name: "projectWorkbench.activity" }),
    ).toHaveAttribute("aria-selected", "true");
    await user.type(
      screen.getByLabelText("projectWorkbench.taskPrompt"),
      "Summarize the sources",
    );
    await user.click(
      screen.getByRole("tab", { name: "projectWorkbench.plans" }),
    );
    expect(screen.getByText("plans content")).toBeVisible();
    await user.click(
      screen.getByRole("tab", { name: "projectWorkbench.tasks" }),
    );
    expect(screen.getByText("task list")).toBeVisible();
    await user.click(
      screen.getByRole("tab", { name: "projectWorkbench.assets" }),
    );
    expect(screen.getByText("guide:project-one")).toBeVisible();
    expect(screen.getByLabelText("projectWorkbench.taskPrompt")).toHaveValue(
      "Summarize the sources",
    );
    await user.click(
      screen.getByRole("button", { name: "projectWorkbench.manageFiles" }),
    );
    expect(await screen.findByText("workspace:project-one")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "projects.newTask" }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith("Summarize the sources"),
    );
  });
  it("keeps the selected library source and draft across tabs and a failed task creation", async () => {
    sources.list.mockResolvedValue({
      items: [{ name: "Notes.md", kind: "file", id: "notes" }],
      total: 1,
    });
    sources.document.mockResolvedValue({
      title: "Notes.md",
      content: "Test notes",
      truncated: false,
    });
    const user = userEvent.setup();
    mount({ libraryUserId: 91 });
    await user.type(
      screen.getByLabelText("projectWorkbench.taskPrompt"),
      "Brief",
    );
    await user.click(
      screen.getByRole("button", { name: "mediaReference.pick" }),
    );
    await user.click(await screen.findByRole("button", { name: "Notes.md" }));
    await screen.findByText(/mediaReference.added/);
    await user.click(
      screen.getByRole("button", { name: "mediaReference.done" }),
    );
    await user.click(
      screen.getByRole("tab", { name: "projectWorkbench.tasks" }),
    );
    create.mockResolvedValueOnce(false);
    await user.click(screen.getByRole("button", { name: "projects.newTask" }));
    expect(readReference(create.mock.calls[0][0])).toMatchObject({
      prompt: "Brief",
      snapshots: [{ kind: "library", sourceId: "notes", title: "Notes.md" }],
    });
    expect(screen.getByLabelText("projectWorkbench.taskPrompt")).toHaveValue(
      "Brief",
    );
    expect(
      screen.getByRole("button", { name: "mediaReference.remove" }),
    ).toBeVisible();
  });
  it("preserves text when task creation fails", async () => {
    create.mockResolvedValue(false);
    const user = userEvent.setup();
    mount();
    await user.type(
      screen.getByLabelText("projectWorkbench.taskPrompt"),
      "Do not lose this draft",
    );
    await user.click(screen.getByRole("button", { name: "projects.newTask" }));
    await waitFor(() => expect(create).toHaveBeenCalledOnce());
    expect(screen.getByLabelText("projectWorkbench.taskPrompt")).toHaveValue(
      "Do not lose this draft",
    );
  });
  it("keeps planning accessible while a project is stopped and hides owner controls", async () => {
    const user = userEvent.setup();
    mount({ project: { ...project, state: "stopped" }, canManage: false });
    expect(
      screen.getByRole("button", { name: "projects.newTask" }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "projects.access" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "projectWorkbench.allSettings" }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("tab", { name: "projectWorkbench.plans" }),
    );
    expect(screen.getByText("plans content")).toBeVisible();
  });
  it("keeps viewer tasks read only", () => {
    mount({
      project: { ...project, project_role: "viewer" },
      canManage: false,
    });
    expect(
      screen.queryByRole("button", { name: "projects.newTask" }),
    ).toBeNull();
    expect(screen.getByText("projectMembers.readOnly")).toBeVisible();
  });
  it("searches existing accounts before enabling invitations", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(
      screen.getByRole("button", { name: "projectMembers.invite" }),
    );
    const picker = await screen.findByRole("combobox", {
      name: "projectMembers.account",
    });
    await waitFor(() => expect(picker).toBeEnabled());
    const invite = screen.getByRole("button", { name: "projectMembers.add" });
    await user.type(picker, "lee");
    expect(invite).toBeDisabled();
    await user.click(await screen.findByText("Bob Lee · bob"));
    expect(invite).toBeEnabled();
  });
  it("routes access settings and allows restoring the collapsed configuration panel", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(
      screen.getByRole("button", { name: "projectMembers.invite" }),
    );
    await waitFor(() => expect(screen.getByText("pending-peer")).toBeVisible());
    expect(
      screen.getByRole("button", { name: "projectReview.approve" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "projectReview.reject" }),
    ).toBeEnabled();
    await user.click(
      await screen.findByRole("button", { name: "projects.access" }),
    );
    expect(configure).toHaveBeenCalledWith("access");
    await user.click(
      screen.getByRole("button", { name: "projectWorkbench.collapseConfig" }),
    );
    expect(
      screen.queryByRole("complementary", { name: "projects.configure" }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "projectWorkbench.expandConfig" }),
    );
    expect(
      screen.getByRole("complementary", { name: "projects.configure" }),
    ).toBeVisible();
  });
});
