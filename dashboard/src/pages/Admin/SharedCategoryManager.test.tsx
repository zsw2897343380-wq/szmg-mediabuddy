import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import SharedCategoryManager from "./SharedCategoryManager";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  rename: vi.fn(),
  move: vi.fn(),
  remove: vi.fn(),
  changed: vi.fn(),
}));

vi.mock("../../api/modules/sharedCategories", () => ({
  sharedCategoriesApi: mocks,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.create.mockResolvedValue({});
  mocks.move.mockResolvedValue([]);
});

it("creates a secondary category under the selected shared catalog root", async () => {
  render(
    <SharedCategoryManager
      kind="experts"
      categories={[
        {
          category_id: "media",
          category_key: "media",
          parent_id: null,
          name: "媒体专家",
          sort_order: 0,
        },
        {
          category_id: "industry",
          category_key: "industry",
          parent_id: null,
          name: "行业专家",
          sort_order: 10,
        },
      ]}
      onChange={mocks.changed}
    />,
  );
  const media = screen.getByText("媒体专家").closest("section")!;
  fireEvent.click(
    within(media).getByRole("button", {
      name: "sharedCategories.addSecondary",
    }),
  );
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("sharedCategories.name"), {
    target: { value: "内容策划" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "OK" }));
  await waitFor(() =>
    expect(mocks.create).toHaveBeenCalledWith("experts", "内容策划", "media"),
  );
  expect(mocks.changed).toHaveBeenCalledOnce();
});

it("moves an existing category and announces the result once", async () => {
  render(
    <SharedCategoryManager
      kind="skills"
      categories={[
        {
          category_id: "one",
          category_key: "one",
          parent_id: null,
          name: "媒体技能",
          sort_order: 0,
        },
        {
          category_id: "two",
          category_key: "two",
          parent_id: null,
          name: "工具",
          sort_order: 10,
        },
      ]}
      onChange={mocks.changed}
    />,
  );
  const second = screen.getByText("工具").closest("section")!;
  fireEvent.click(
    within(second).getByRole("button", { name: "sharedCategories.moveUp" }),
  );
  await waitFor(() =>
    expect(mocks.move).toHaveBeenCalledWith("skills", "two", "up"),
  );
  expect(mocks.changed).toHaveBeenCalledOnce();
  expect(screen.getByRole("status")).toHaveTextContent(
    "sharedCategories.moved",
  );
});
