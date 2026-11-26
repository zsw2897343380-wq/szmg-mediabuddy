import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OctopAgent } from "../../../context/AgentContext";
import type { PublishedExpert } from "../../../api/modules/publishedExperts";
import WorkBuddyExpertCenter from "./WorkBuddyExpertCenter";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  published: vi.fn(),
  categories: vi.fn(),
  setActiveAgent: vi.fn(),
  create: vi.fn(),
  manage: vi.fn(),
}));
vi.mock("../../../api/modules/expertMarket", () => ({
  expertMarketApi: { list: mocks.list, get: mocks.get },
}));
vi.mock("../../../api/modules/publishedExperts", () => ({
  publishedExpertsApi: { get: mocks.published },
}));
vi.mock("../../../api/modules/sharedCategories", () => ({
  sharedCategoriesApi: { list: mocks.categories },
}));
vi.mock("../../../context/AgentContext", () => ({
  useAgent: () => ({ setActiveAgent: mocks.setActiveAgent }),
}));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
vi.mock("../../../components/Markdown/LazyMarkdown", () => ({
  default: ({ content }: { content: string }) => <p>{content}</p>,
}));
vi.mock("./iconForName", () => ({ ExpertIcon: () => <span /> }));
const expert = {
  id: "media-writer",
  slug: "workbuddy-hot-news-writer",
  name: "新闻写作专家",
  description: "撰写新闻",
  created_at: "2026-01-01",
  quick_prompts: [{ title: { zh: "拟定提纲" }, prompt: { zh: "请拟定提纲" } }],
} as PublishedExpert;
const planner = {
  id: "media-planner",
  slug: "workbuddy-global-topic-planner",
  name: "策划专家",
  description: "策划选题",
  created_at: "2026-01-02",
} as PublishedExpert;
function Location() {
  const l = useLocation();
  return (
    <output data-testid="route">
      {JSON.stringify({ path: l.pathname, state: l.state })}
    </output>
  );
}
function Center(props: Partial<Parameters<typeof WorkBuddyExpertCenter>[0]>) {
  const [teams, setTeams] = useState(false);
  return (
    <MemoryRouter>
      <WorkBuddyExpertCenter
        publishedExperts={[expert, planner]}
        agents={[]}
        loading={false}
        lang="zh"
        onManage={mocks.manage}
        onCreate={mocks.create}
        teamsContent={<p>Teams management</p>}
        showTeams={teams}
        onSectionChange={setTeams}
        {...props}
      />
      <Location />
    </MemoryRouter>
  );
}
function openWriter() {
  const cards = screen.getAllByRole("button", { name: /新闻写作专家/ });
  fireEvent.click(cards[cards.length - 1]);
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.list.mockResolvedValue({ items: [], scenes: [] });
  mocks.categories.mockResolvedValue([
    {
      category_id: "media",
      category_key: "media",
      parent_id: null,
      name: "媒体专家",
      sort_order: 0,
    },
    {
      category_id: "行业专家",
      category_key: "行业专家",
      parent_id: null,
      name: "行业专家",
      sort_order: 10,
    },
    ...[
      ["topic-planning", "策划能手"],
      ["outline-planning", "提纲巧手"],
      ["article-production", "写稿专家"],
      ["fact-checking", "信息核查官"],
      ["viral-creation", "爆款标题王"],
      ["data-analysis", "数据分析"],
      ["spoken-script", "口播脚本"],
      ["content-operations", "内容运营"],
      ["office-collaboration", "办公协作"],
    ].map(([key, name], index) => ({
      category_id: `media:${key}`,
      category_key: key,
      parent_id: "media",
      name,
      sort_order: (index + 1) * 10,
    })),
    {
      category_id: "行业专家:调查",
      category_key: "调查",
      parent_id: "行业专家",
      name: "调查",
      sort_order: 10,
    },
  ]);
  mocks.published.mockResolvedValue({
    ...expert,
    file_contents: [{ name: "SOUL.md", content: "完整能力介绍" }],
  });
});

describe("WorkBuddy expert center on main", () => {
  it("uses managed primary and secondary categories and hides unpublished entries", async () => {
    render(
      <Center
        publishedExperts={[
          {
            ...expert,
            primary_category: "行业专家",
            category: "调查",
            published: true,
          },
          {
            ...planner,
            primary_category: "隐藏分类",
            category: "计划",
            published: false,
          },
        ]}
      />,
    );
    expect(screen.queryByRole("tab", { name: "隐藏分类" })).toBeNull();
    expect(screen.queryByRole("button", { name: /新闻写作专家/ })).toBeNull();
    fireEvent.click(await screen.findByRole("tab", { name: "行业专家" }));
    expect(
      screen.getAllByRole("button", { name: /新闻写作专家/ }).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /策划专家/ })).toBeNull();
    expect(
      within(
        screen.getByRole("group", { name: "experts.workbuddy.categories" }),
      ).getByRole("button", { name: /调查/ }),
    ).toBeInTheDocument();
  });
  it("shows newly published experts without requiring a legacy slug", () => {
    render(
      <Center
        publishedExperts={[
          {
            ...expert,
            id: "new",
            slug: "new-expert",
            name: "New database expert",
          },
        ]}
      />,
    );
    expect(
      screen.getByRole("button", { name: /New database expert/ }),
    ).toBeInTheDocument();
    expect(mocks.list).not.toHaveBeenCalled();
  });
  it("shows nine scene cards and real media publications by default without fetching market", async () => {
    render(<Center />);
    expect(
      await screen.findByRole("tab", { name: "媒体专家" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(
      within(
        screen.getByRole("region", {
          name: "experts.workbuddy.featuredScenes",
        }),
      ).getAllByRole("article"),
    ).toHaveLength(9);
    expect(
      screen.getAllByRole("button", { name: "experts.workbuddy.summon" }),
    ).toHaveLength(2);
    expect(mocks.list).not.toHaveBeenCalled();
  });
  it("shows an explicit empty state instead of creating sample templates", () => {
    render(<Center publishedExperts={[]} />);
    expect(
      screen.getByText("experts.workbuddy.mediaEmpty"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "experts.workbuddy.summon" }),
    ).toBeNull();
  });
  it("combines category and search and retains personal/team management", async () => {
    render(<Center />);
    await screen.findByRole("tab", { name: "媒体专家" });
    const filters = screen.getByRole("group", {
      name: "experts.workbuddy.categories",
    });
    fireEvent.click(
      within(filters).getByRole("button", {
        name: "写稿专家",
      }),
    );
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "新闻" },
    });
    expect(
      screen.getByRole("button", { name: /新闻写作专家/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /策划专家/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "experts.myExperts" }));
    expect(mocks.manage).toHaveBeenCalledOnce();
    fireEvent.click(
      screen.getByRole("tab", { name: "experts.workbuddy.teams" }),
    );
    expect(screen.getByText("Teams management")).toBeInTheDocument();
  });
  it("opens current published detail API and prefills an owned installed expert", async () => {
    render(
      <Center
        agents={[
          {
            agent_id: "own-writer",
            published_expert_id: expert.id,
            config: {},
          } as OctopAgent,
        ]}
      />,
    );
    openWriter();
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("完整能力介绍")).toBeInTheDocument();
    expect(mocks.published).toHaveBeenCalledWith(expert.id);
    fireEvent.click(within(dialog).getByRole("button", { name: "拟定提纲" }));
    expect(mocks.setActiveAgent).toHaveBeenCalledWith("own-writer");
    expect(screen.getByTestId("route").textContent).toContain(
      '"prefillInput":"请拟定提纲"',
    );
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("ignores late details after closing the dialog", async () => {
    let resolve!: (value: object) => void;
    mocks.published.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    render(<Center />);
    openWriter();
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Close",
      }),
    );
    await act(async () =>
      resolve({
        ...expert,
        file_contents: [{ name: "SOUL.md", content: "Late body" }],
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText("Late body")).toBeNull();
  });
  it("loads the main market separately and delegates creation with its original source", async () => {
    const cloud = {
      id: "skillhub:writer",
      slug: "writer",
      label: { zh: "云端专家" },
      description: { zh: "推荐模板" },
      scene: "tech",
      content: { zh: "云端详情" },
    };
    mocks.list.mockResolvedValue({ items: [cloud], scenes: ["tech"] });
    mocks.get.mockResolvedValue(cloud);
    render(<Center />);
    fireEvent.click(
      screen.getByRole("tab", { name: "experts.workbuddy.experts" }),
    );
    const cards = await screen.findAllByRole("button", { name: /云端专家/ });
    expect(screen.queryByRole("button", { name: /新闻写作专家/ })).toBeNull();
    fireEvent.click(cards[cards.length - 1]);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("云端详情")).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "experts.workbuddy.summonNow",
      }),
    );
    expect(mocks.create).toHaveBeenCalledWith(
      { kind: "market", expert: cloud },
      undefined,
    );
  });
  it("does not show shared-category scenes in an empty expert market", async () => {
    render(<Center />);
    fireEvent.click(
      screen.getByRole("tab", { name: "experts.workbuddy.experts" }),
    );
    await waitFor(() => expect(mocks.list).toHaveBeenCalled());
    expect(
      screen.queryByRole("region", {
        name: "experts.workbuddy.featuredScenes",
      }),
    ).toBeNull();
  });
});
