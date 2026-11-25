import {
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
  listMounted: vi.fn(),
  replaceMounted: vi.fn(),
  getSkill: vi.fn(),
  market: vi.fn(),
}));
vi.mock("../../api/modules/skillPackages", () => ({ skillPackagesApi: mocks }));
vi.mock("../../context/AgentContext", () => ({
  useAgent: () => ({ agents: [{ agent_id: "a", config: {} }] }),
}));
vi.mock("../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ role: "admin" }),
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
  skills: [{ slug: "writer", name: title, description: "Description" }],
});
function catalog(agentId: string | null = null) {
  return render(
    <MemoryRouter>
      <SkillCatalog agentId={agentId} />
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.catalog.mockResolvedValue([
    pack("p1", "Writer"),
    pack("p2", "Reviewer"),
  ]);
  mocks.listMounted.mockResolvedValue({ package_ids: [] });
  mocks.replaceMounted.mockResolvedValue({ package_ids: ["p1"] });
  mocks.getSkill.mockResolvedValue({ body: "Database body" });
});
describe("database skill catalog", () => {
  it("defaults to package skills without an agent or remote market request", async () => {
    catalog();
    expect(
      await screen.findByRole("button", { name: "Writer" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Reviewer" }),
    ).toBeInTheDocument();
    expect(mocks.listMounted).not.toHaveBeenCalled();
    expect(mocks.market).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Writer" }));
    expect(await screen.findByText("Database body")).toBeInTheDocument();
    expect(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "skills.mountPackage",
      }),
    ).toBeDisabled();
  });
  it("filters by package, search and mounted state, then reads new skills on refresh", async () => {
    mocks.listMounted.mockResolvedValue({ package_ids: ["p1"] });
    catalog("a");
    await screen.findByRole("button", { name: "Writer" });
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
  it("keeps the catalog readable if agent mounts fail", async () => {
    mocks.listMounted.mockRejectedValue(new Error("Agent offline"));
    catalog("a");
    expect(
      await screen.findByRole("button", { name: "Writer" }),
    ).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("Agent offline");
  });
  it("retains other packages when mounting the selected skill's package", async () => {
    catalog("a");
    fireEvent.click(await screen.findByRole("button", { name: "Writer" }));
    await screen.findByText("Database body");
    mocks.listMounted.mockResolvedValue({ package_ids: ["other"] });
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "skills.mountPackage",
      }),
    );
    await waitFor(() =>
      expect(mocks.replaceMounted).toHaveBeenCalledWith("a", ["other", "p1"]),
    );
  });
  it("does not mount or query bridge agent packages", async () => {
    catalog("bridge:remote");
    fireEvent.click(await screen.findByRole("button", { name: "Writer" }));
    await screen.findByText("Database body");
    expect(
      screen.getByRole("button", { name: "skills.mountPackage" }),
    ).toBeDisabled();
    expect(mocks.listMounted).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "capabilityCenter.skillMarket" }),
    );
    expect(mocks.market).toHaveBeenCalled();
  });
});
