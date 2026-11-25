import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SkillCatalog from "./SkillCatalog";

const mocks = vi.hoisted(() => ({
  catalog: vi.fn(),
  listAgentSkills: vi.fn(),
  copyToWorkspace: vi.fn(),
  getSkill: vi.fn(),
  market: vi.fn(),
  success: vi.fn(),
  agents: [{ agent_id: "a", name: "My expert", is_owner: true, config: {} }],
}));
vi.mock("../../api/modules/skillPackages", () => ({ skillPackagesApi: mocks }));
vi.mock("../../context/AgentContext", () => ({
  useAgent: () => ({ agents: mocks.agents }),
}));
vi.mock("../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    id: 2,
    role: "user",
    permissions: ["skill_packages", "skill_market"],
  }),
}));
vi.mock("../../utils/antdMessage", () => ({
  message: { success: mocks.success },
}));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
vi.mock("../../components/Markdown/LazyMarkdown", () => ({
  default: ({ content }: { content: string }) => <p>{content}</p>,
}));
vi.mock("./CatalogImport", () => ({ default: () => null }));
vi.mock("../Agent/Skills/components/SkillsTabs", () => ({
  default: () => <p>Personal skills</p>,
}));
vi.mock("../Agent/Skills/useSkills", () => ({ useSkills: () => ({}) }));
vi.mock("../Agent/Skills/components/InstalledSkillsTab", () => ({
  default: () => null,
}));
vi.mock("../Agent/Skills/components/SkillHubTab", () => ({
  default: (props: unknown) => {
    mocks.market(props);
    return <p>Remote market</p>;
  },
}));
const pack = (id: string, title: string) => ({
  id,
  name: `Package ${id}`,
  shared: true,
  visibility: "all",
  can_copy: true,
  skills: [
    { slug: title.toLowerCase(), name: title, description: "Description" },
  ],
});
function view(agentId: string | null = null) {
  return (
    <MemoryRouter>
      <SkillCatalog agentId={agentId} />
    </MemoryRouter>
  );
}
function installButton() {
  return within(screen.getByRole("dialog")).getByRole("button", {
    name: "skills.install",
  });
}
async function openWriter() {
  fireEvent.click(await screen.findByRole("button", { name: "Writer" }));
  await screen.findByText("Database body");
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.agents = [
    { agent_id: "a", name: "My expert", is_owner: true, config: {} },
  ];
  mocks.catalog.mockResolvedValue([
    pack("p1", "Writer"),
    pack("p2", "Reviewer"),
  ]);
  mocks.listAgentSkills.mockResolvedValue([]);
  mocks.copyToWorkspace.mockResolvedValue({ copied: ["writer"] });
  mocks.getSkill.mockResolvedValue({ body: "Database body" });
});
describe("company skill catalog", () => {
  it("lets regular users browse without an expert and offers an expert entry point", async () => {
    render(view());
    await openWriter();
    expect(
      screen.getByRole("button", { name: "Reviewer" }),
    ).toBeInTheDocument();
    expect(installButton()).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "capabilityCenter.manageExperts" }),
    ).toBeInTheDocument();
    expect(mocks.listAgentSkills).not.toHaveBeenCalled();
    expect(mocks.market).not.toHaveBeenCalled();
  });
  it("filters by workspace skill, category and search, and reloads on refresh", async () => {
    mocks.listAgentSkills.mockResolvedValue([
      { slug: "writer", name: "Writer", kind: "workspace" },
    ]);
    render(view("a"));
    await screen.findByLabelText("skills.installed");
    fireEvent.click(
      screen.getByRole("checkbox", { name: "capabilityCenter.hideInstalled" }),
    );
    expect(screen.queryByRole("button", { name: "Writer" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Package p2" }));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "review" },
    });
    expect(
      screen.getByRole("button", { name: "Reviewer" }),
    ).toBeInTheDocument();
    mocks.catalog.mockResolvedValue([pack("p3", "Review new")]);
    fireEvent.click(screen.getByRole("button", { name: "common.refresh" }));
    expect(
      await screen.findByRole("button", { name: "Review new" }),
    ).toBeInTheDocument();
  });
  it("copies only the chosen skill without overwriting or installing its siblings", async () => {
    const source = pack("p1", "Writer");
    source.skills.push({
      slug: "reviewer",
      name: "Reviewer",
      description: "Review",
    });
    mocks.catalog.mockResolvedValue([source]);
    render(view("a"));
    await openWriter();
    await waitFor(() => expect(installButton()).toBeEnabled());
    fireEvent.click(installButton());
    await waitFor(() =>
      expect(mocks.copyToWorkspace).toHaveBeenCalledWith("a", "p1", {
        skill_slugs: ["writer"],
        overwrite: false,
      }),
    );
    expect(
      await screen.findByRole("button", { name: "skills.installed" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(
      screen.getByRole("checkbox", { name: "capabilityCenter.hideInstalled" }),
    );
    expect(screen.queryByRole("button", { name: "Writer" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Reviewer" }),
    ).toBeInTheDocument();
  });
  it("does not confuse mounted package skills with personal installs", async () => {
    mocks.listAgentSkills.mockResolvedValue([
      { slug: "writer", name: "Writer", kind: "package" },
    ]);
    render(view("a"));
    await openWriter();
    await waitFor(() => expect(installButton()).toBeEnabled());
  });
  it("keeps browsing available but disables installation when status cannot be read", async () => {
    mocks.listAgentSkills.mockRejectedValue(new Error("Agent offline"));
    render(view("a"));
    await openWriter();
    expect(installButton()).toBeDisabled();
    expect(
      within(screen.getByRole("dialog")).getByRole("alert"),
    ).toHaveTextContent("Agent offline");
  });
  it("honors the package copy policy", async () => {
    mocks.catalog.mockResolvedValue([
      { ...pack("p1", "Writer"), can_copy: false },
    ]);
    render(view("a"));
    await openWriter();
    expect(installButton()).toBeDisabled();
    expect(screen.getByText("skills.copyDenied")).toBeInTheDocument();
  });
  it.each(["bridge:remote", "someone-else"])(
    "does not install into an unowned or bridge expert: %s",
    async (agentId) => {
      mocks.agents.push({
        agent_id: agentId,
        name: "Other",
        is_owner: false,
        config: {},
      });
      render(view(agentId));
      await openWriter();
      expect(installButton()).toBeDisabled();
      expect(mocks.listAgentSkills).not.toHaveBeenCalled();
    },
  );
  it("uses workspace copying for remote storage too", async () => {
    mocks.agents[0].config = { backend: { type: "postgresql" } };
    render(view("a"));
    await openWriter();
    await waitFor(() => expect(installButton()).toBeEnabled());
    fireEvent.click(installButton());
    await waitFor(() => expect(mocks.copyToWorkspace).toHaveBeenCalledOnce());
  });
  it("does not carry installed state into a different expert", async () => {
    mocks.agents.push({
      agent_id: "b",
      name: "Second",
      is_owner: true,
      config: {},
    });
    mocks.listAgentSkills.mockResolvedValueOnce([
      { slug: "writer", name: "Writer", kind: "workspace" },
    ]);
    const page = render(view("a"));
    await openWriter();
    expect(
      await screen.findByRole("button", { name: "skills.installed" }),
    ).toBeDisabled();
    page.rerender(view("b"));
    await waitFor(() => expect(installButton()).toBeEnabled());
    fireEvent.click(installButton());
    await waitFor(() =>
      expect(mocks.copyToWorkspace).toHaveBeenCalledWith("b", "p1", {
        skill_slugs: ["writer"],
        overwrite: false,
      }),
    );
  });
  it("ignores a stale status response after switching experts", async () => {
    let resolveOld!: (value: unknown[]) => void;
    mocks.listAgentSkills.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
    );
    mocks.agents.push({
      agent_id: "b",
      name: "Second",
      is_owner: true,
      config: {},
    });
    const page = render(view("a"));
    await openWriter();
    page.rerender(view("b"));
    await waitFor(() => expect(installButton()).toBeEnabled());
    await act(async () =>
      resolveOld([{ slug: "writer", name: "Writer", kind: "workspace" }]),
    );
    expect(installButton()).toBeEnabled();
  });
  it("shows installation errors and permits retry without a false success", async () => {
    mocks.copyToWorkspace.mockRejectedValueOnce(new Error("Copy failed"));
    render(view("a"));
    await openWriter();
    await waitFor(() => expect(installButton()).toBeEnabled());
    fireEvent.click(installButton());
    expect(await screen.findByText("Copy failed")).toBeInTheDocument();
    expect(mocks.success).not.toHaveBeenCalled();
    await waitFor(() => expect(installButton()).toBeEnabled());
    fireEvent.click(installButton());
    expect(
      await screen.findByRole("button", { name: "skills.installed" }),
    ).toBeDisabled();
  });
});
