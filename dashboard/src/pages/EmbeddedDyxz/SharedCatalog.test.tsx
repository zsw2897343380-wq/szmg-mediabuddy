import { fireEvent, render, screen, within } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import SharedCatalog from "./SharedCatalog";

vi.mock("../../api/modules/sharedCategories", () => ({
  sharedCategoriesApi: {
    list: async () => [{ category_key: "media", name: "媒体专家" }],
  },
}));
vi.mock("../../api/modules/publishedExperts", () => ({
  publishedExpertsApi: {
    get: async () => ({
      file_contents: [
        {
          name: "skills/write/SKILL.md",
          content: "---\ndescription: >\n  Draft articles\n---\nPrivate body",
        },
      ],
    }),
    list: async () => [
      {
        id: "report",
        name: "写稿专家",
        primary_category: "media",
        published: true,
      },
      { id: "private", name: "未上架专家", published: false },
    ],
  },
}));
vi.mock("../../api/modules/sharedSkills", () => ({
  sharedSkillsApi: {
    getSkill: async () => ({ body: "Search instructions" }),
    catalog: async () => [{ name: "搜索", slug: "search", published: true }],
    listAgentSkills: async () => [
      { name: "检索", slug: "search", kind: "workspace", enabled: true },
      { name: "翻译", slug: "translate", kind: "workspace", enabled: true },
      { name: "停用", slug: "disabled", kind: "workspace", enabled: false },
    ],
  },
}));
const surface = {
  menu_visible: true,
  groups: [],
  items: ["experts", "skills", "connectors"].map((key) => ({
    key,
    enabled: true,
    name: key,
    name_en: key,
    icon: "",
    group: null,
  })),
};
import { MemoryRouter } from "react-router-dom";
vi.mock("../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    id: 1,
    role: "user",
    permissions: [],
  }),
}));
it("shows published experts with category names and a single summon action", async () => {
  const onUse = vi.fn();
  render(
    <MemoryRouter>
      <SharedCatalog
        surface={surface}
        kind="experts"
        agentId={null}
        busy={false}
        onUse={onUse}
      />
    </MemoryRouter>,
  );
  const card = within(await screen.findByRole("article"));
  expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual([
    "experts",
    "skills",
    "connectors",
  ]);
  expect(screen.getByText("媒体专家")).toBeVisible();
  expect(screen.queryByText("未上架专家")).toBeNull();
  fireEvent.click(card.getByRole("button"));
  expect(onUse).toHaveBeenCalledWith(expect.objectContaining({ id: "report" }));
});
it("shows each published or active workspace skill once and passes the selected slug", async () => {
  const onUse = vi.fn();
  render(
    <MemoryRouter>
      <SharedCatalog
        surface={surface}
        kind="skills"
        agentId="expert"
        busy={false}
        onUse={onUse}
      />
    </MemoryRouter>,
  );
  await screen.findByText("翻译");
  expect(screen.getAllByRole("article")).toHaveLength(2);
  expect(screen.queryByText("停用")).toBeNull();
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "翻译" },
  });
  fireEvent.click(within(screen.getByRole("article")).getByRole("button"));
  expect(onUse).toHaveBeenCalledWith(
    expect.objectContaining({ slug: "translate" }),
  );
});

it.each([
  ["experts", "写稿专家", "Draft articles"],
  ["skills", "搜索", "Search instructions"],
] as const)("previews %s before using it", async (kind, name, content) => {
  const onUse = vi.fn();
  render(
    <MemoryRouter>
      <SharedCatalog
        kind={kind}
        agentId={null}
        busy={false}
        surface={surface}
        onUse={onUse}
      />
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByText(name));
  const dialog = within(await screen.findByRole("dialog"));
  expect(await dialog.findByText(content)).toBeVisible();
  expect(onUse).not.toHaveBeenCalled();
  fireEvent.click(
    dialog.getByRole("button", { name: /召\s*唤|使\s*用|summon|use/i }),
  );
  expect(onUse).toHaveBeenCalledTimes(1);
});
