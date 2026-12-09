import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { request } from "../../api/request";
import type { OctopAgent } from "../../context/AgentContext";
import type { ProjectTemplate } from "../../api/modules/projects";
import ProjectForm from "./ProjectForm";

vi.mock("../../api/request", () => ({ request: vi.fn() }));
vi.mock("../../hooks/useAgentFormResources", () => ({
  useAgentFormResources: () => ({ models: [], modelsLoading: false }),
}));
vi.mock("../../hooks/useIsMobile", () => ({ useIsMobile: () => false }));
vi.mock("../../api/modules/skillPackages", () => ({
  skillPackagesApi: { list: () => Promise.resolve([]) },
}));
vi.mock("../../components/ResourceVisibilityFields", () => ({
  ResourceVisibilityFormItem: () => null,
}));
vi.mock("../Experts/components/ExpertComposerDefaultsFields", async () => {
  const { Form, Input } = await import("antd");
  return {
    default: () => (
      <>
        <Form.Item name="knowledge_base_ids" hidden>
          <Input />
        </Form.Item>
        <Form.Item name="mcp_servers" hidden>
          <Input />
        </Form.Item>
      </>
    ),
  };
});

describe("ProjectForm", () => {
  const getComputedStyle = window.getComputedStyle;
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, "getComputedStyle").mockImplementation((element) =>
      getComputedStyle(element),
    );
  });
  afterEach(() => vi.mocked(window.getComputedStyle).mockRestore());
  it("creates a template project with editable defaults and a server-side starter kit", async () => {
    const user = userEvent.setup();
    const template: ProjectTemplate = {
      id: "testing",
      locale: "en",
      name: "Bug tracking",
      description: "Test a release",
      instructions: "Keep unexecuted tests unexecuted",
      starter: "Read the sample",
      files: [],
    };
    vi.mocked(request).mockResolvedValue({ agent_id: "p1", kind: "project" });
    const saved = vi.fn();
    render(
      <ProjectForm
        template={template}
        onClose={() => undefined}
        onSaved={saved}
      />,
    );
    expect(screen.getByLabelText("projects.name")).toHaveValue("Bug tracking");
    expect(screen.getByLabelText("projects.instructions")).toHaveValue(
      template.instructions,
    );
    await user.clear(screen.getByLabelText("projects.name"));
    await user.type(screen.getByLabelText("projects.name"), "Release QA");
    await user.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
    expect(
      JSON.parse(vi.mocked(request).mock.calls[0][1]!.body as string),
    ).toMatchObject({
      name: "Release QA",
      project_template_id: "testing",
      kind: "project",
      visibility: "owner",
      system_prompt: template.instructions,
    });
  });
  it("validates before posting and creates a private project with its instructions", async () => {
    const user = userEvent.setup();
    const saved = vi.fn();
    vi.mocked(request).mockResolvedValue({
      agent_id: "project-1",
      kind: "project",
    });
    render(<ProjectForm onClose={() => undefined} onSaved={saved} />);
    await user.click(screen.getByRole("button", { name: "common.save" }));
    expect(await screen.findByText("projects.nameRequired")).toBeVisible();
    expect(request).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("projects.name"), "Release");
    await user.type(
      screen.getByLabelText("projects.instructions"),
      "Include test results.",
    );
    await user.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
    const [path, options] = vi.mocked(request).mock.calls[0];
    expect(path).toBe("/agents");
    expect(JSON.parse(options!.body as string)).toMatchObject({
      kind: "project",
      name: "Release",
      system_prompt: "Include test results.",
      visibility: "owner",
      group_ids: [],
      knowledge_base_ids: [],
      mcp_servers: [],
      skill_package_ids: [],
      default_model: null,
    });
  });

  it("preserves entered settings after a failed save", async () => {
    const user = userEvent.setup();
    vi.mocked(request).mockRejectedValue(new Error("Save failed"));
    render(<ProjectForm onClose={() => undefined} onSaved={vi.fn()} />);
    await user.type(screen.getByLabelText("projects.name"), "Release");
    await user.click(screen.getByRole("button", { name: "common.save" }));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByLabelText("projects.name")).toHaveValue("Release");
    expect(screen.getByRole("button", { name: "common.save" })).toBeEnabled();
  });

  it("updates resource defaults without changing the project kind", async () => {
    const user = userEvent.setup();
    const project = {
      agent_id: "p1",
      name: "Release",
      kind: "project",
      visibility: "groups",
      group_ids: ["crew"],
      knowledge_base_ids: ["kb"],
      mcp_servers: ["docs__1"],
      skill_package_ids: ["skills"],
      system_prompt: "Brief",
    } as OctopAgent;
    vi.mocked(request).mockResolvedValue(project);
    render(
      <ProjectForm
        project={project}
        onClose={() => undefined}
        onSaved={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(request).toHaveBeenCalledOnce());
    const [path, options] = vi.mocked(request).mock.calls[0];
    expect(path).toBe("/agents/p1");
    expect(options?.method).toBe("PATCH");
    const body = JSON.parse(options!.body as string);
    expect(body).toMatchObject({
      knowledge_base_ids: ["kb"],
      mcp_servers: ["docs__1"],
      skill_package_ids: ["skills"],
      visibility: "groups",
      group_ids: ["crew"],
    });
    expect(body).not.toHaveProperty("kind");
  });
});
