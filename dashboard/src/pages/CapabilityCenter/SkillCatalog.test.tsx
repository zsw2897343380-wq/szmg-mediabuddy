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
  categories: vi.fn(),
  listAgentSkills: vi.fn(),
  install: vi.fn(),
  getSkill: vi.fn(),
  market: vi.fn(),
  success: vi.fn(),
  importFromUrl: vi.fn(),
  permissions: ["skill_packages", "skill_market"],
  agents: [{ agent_id: "a", name: "My expert", is_owner: true, config: {} }],
}));
vi.mock("../../api/modules/sharedSkills", () => ({ sharedSkillsApi: mocks }));
vi.mock("../../api/modules/sharedCategories", () => ({
  sharedCategoriesApi: { list: mocks.categories },
}));
vi.mock("../../context/AgentContext", () => ({
  useAgent: () => ({ agents: mocks.agents }),
}));
vi.mock("../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    id: 2,
    role: "user",
    permissions: mocks.permissions,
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
vi.mock("../Agent/Skills/useSkills", () => ({
  useSkills: () => ({ importing: false, importFromUrl: mocks.importFromUrl }),
}));
vi.mock("../Agent/Skills/components/SkillImportModal", () => ({
  SkillImportModal: ({
    open,
    onImportUrl,
  }: {
    open: boolean;
    onImportUrl: (
      url: string,
      options: { overwrite: boolean },
    ) => Promise<boolean>;
  }) =>
    open ? (
      <button
        onClick={() =>
          void onImportUrl("https://example.com/personal.zip", {
            overwrite: false,
          })
        }
      >
        Import personal
      </button>
    ) : null,
}));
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
  slug: title.toLowerCase(),
  name: title,
  description: "Description",
  category: `Category ${id}`,
  primary_category: "recommended",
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
  mocks.permissions = ["skill_packages", "skill_market"];
  mocks.agents = [
    { agent_id: "a", name: "My expert", is_owner: true, config: {} },
  ];
  mocks.catalog.mockResolvedValue([
    pack("p1", "Writer"),
    pack("p2", "Reviewer"),
  ]);
  mocks.listAgentSkills.mockResolvedValue([]);
  mocks.install.mockResolvedValue({ copied: ["writer"] });
  mocks.getSkill.mockResolvedValue({ body: "Database body" });
  mocks.categories.mockImplementation(async () => {
    const skills = await mocks.catalog.mock.results.at(-1)?.value;
    const roots = [
      ...new Set(
        skills.map(
          (skill: { primary_category: string }) => skill.primary_category,
        ),
      ),
    ];
    return [
      ...roots.map((key) => ({
        category_id: key,
        category_key: key,
        parent_id: null,
        name: key,
        sort_order: 0,
      })),
      ...skills
        .filter((skill: { category: string }) => !!skill.category)
        .map((skill: { primary_category: string; category: string }) => ({
          category_id: `${skill.primary_category}:${skill.category}`,
          category_key: skill.category,
          parent_id: skill.primary_category,
          name: skill.category,
          sort_order: 0,
        })),
    ];
  });
});
describe("company skill catalog", () => {
  it("shows a shared skill icon and falls back when the image fails", async () => {
    const iconUrl = "https://example.com/media-buddy/icon.png";
    mocks.catalog.mockResolvedValue([
      { ...pack("p1", "Writer"), icon_url: iconUrl },
    ]);
    render(view());
    const card = await screen.findByRole("button", { name: "Writer" });
    const image = card.querySelector("img");
    expect(image).toHaveAttribute("src", iconUrl);
    fireEvent.error(image!);
    expect(card.querySelector("img")).toBeNull();
    expect(card.querySelector("svg")).not.toBeNull();
  });

  it("selects the actual shared category without injecting Recommended", async () => {
    mocks.catalog.mockResolvedValue([
      {
        ...pack("p1", "Writer"),
        primary_category: "媒体技能",
        category: "推荐",
      },
    ]);
    render(view());
    await screen.findByRole("button", { name: "Writer" });
    expect(screen.getByRole("button", { name: "媒体技能" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "推荐" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "skills.rankingRecommended" }),
    ).toBeNull();
  });
  it("filters secondary categories within a dynamically added primary category", async () => {
    mocks.catalog.mockResolvedValue([
      pack("one", "Writer"),
      { ...pack("two", "Design"), primary_category: "设计工具" },
    ]);
    render(view());
    await screen.findByRole("button", { name: "Writer" });
    expect(screen.queryByRole("button", { name: "Category two" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "设计工具" }));
    expect(screen.getByRole("button", { name: "Design" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Writer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Category one" })).toBeNull();
  });
  it("ordinary import uses personal workspace handlers and opens My skills", async () => {
    mocks.permissions = ["skills"];
    mocks.importFromUrl.mockResolvedValue(true);
    render(view("a"));
    await screen.findByRole("button", { name: "Writer" });
    expect(
      screen.queryByRole("button", { name: "sharedSkills.title" }),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "capabilityCenter.importSkill" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Import personal" }));
    await waitFor(() =>
      expect(mocks.importFromUrl).toHaveBeenCalledWith(
        "https://example.com/personal.zip",
        { overwrite: false },
      ),
    );
    expect(await screen.findByText("Personal skills")).toBeInTheDocument();
  });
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
    fireEvent.click(screen.getByRole("button", { name: "Category p2" }));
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
    mocks.catalog.mockResolvedValue([
      pack("p1", "Writer"),
      pack("p1", "Reviewer"),
    ]);
    render(view("a"));
    await openWriter();
    await waitFor(() => expect(installButton()).toBeEnabled());
    fireEvent.click(installButton());
    await waitFor(() =>
      expect(mocks.install).toHaveBeenCalledWith("a", "writer"),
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
    await waitFor(() => expect(mocks.install).toHaveBeenCalledOnce());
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
      expect(mocks.install).toHaveBeenCalledWith("b", "writer"),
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
    mocks.install.mockRejectedValueOnce(new Error("Copy failed"));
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
