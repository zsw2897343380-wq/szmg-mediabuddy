import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SharedCategoryManager from "./SharedCategoryManager";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  rename: vi.fn(),
  reorder: vi.fn(),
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
  mocks.reorder.mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

const rect = (top: number) => ({
  x: 0,
  y: top,
  top,
  left: 0,
  right: 300,
  bottom: top + 80,
  width: 300,
  height: 80,
  toJSON: () => ({}),
});

function mockCategoryRects() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (
        this.matches("section.shared-category-root, .shared-category-child")
      ) {
        return rect(
          Array.from(this.parentElement!.children).indexOf(this) * 100,
        );
      }
      return rect(0);
    },
  );
}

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

it("saves the complete sibling order after keyboard dragging", async () => {
  mockCategoryRects();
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
  const first = screen.getByText("媒体技能").closest("section")!;
  const handle = within(first).getByRole("button", {
    name: "sharedCategories.dragHandle",
  });
  handle.focus();
  fireEvent.keyDown(handle, { code: "Space", key: " " });
  await waitFor(() => expect(handle).toHaveAttribute("aria-pressed", "true"));
  fireEvent.keyDown(document, { code: "ArrowDown", key: "ArrowDown" });
  await waitFor(() =>
    expect(first.style.transform).toContain("translate3d(0px, 100px"),
  );
  fireEvent.keyDown(document, { code: "Space", key: " " });
  await waitFor(() =>
    expect(mocks.reorder).toHaveBeenCalledWith("skills", null, ["two", "one"]),
  );
  expect(mocks.changed).toHaveBeenCalledOnce();
  expect(document.querySelector(".shared-category-status")).toHaveTextContent(
    "sharedCategories.moved",
  );
});

it("restores secondary category order when saving fails", async () => {
  mockCategoryRects();
  mocks.reorder.mockRejectedValueOnce(new Error("save failed"));
  render(
    <SharedCategoryManager
      kind="experts"
      categories={[
        {
          category_id: "media",
          category_key: "media",
          parent_id: null,
          name: "媒体专家",
          sort_order: 10,
        },
        {
          category_id: "one",
          category_key: "one",
          parent_id: "media",
          name: "第一类",
          sort_order: 10,
        },
        {
          category_id: "two",
          category_key: "two",
          parent_id: "media",
          name: "第二类",
          sort_order: 20,
        },
      ]}
      onChange={mocks.changed}
    />,
  );
  const second = screen.getByText("第二类").closest(".shared-category-child")!;
  const handle = within(second as HTMLElement).getByRole("button", {
    name: "sharedCategories.dragHandle",
  });
  handle.focus();
  fireEvent.keyDown(handle, { code: "Space", key: " " });
  await waitFor(() => expect(handle).toHaveAttribute("aria-pressed", "true"));
  fireEvent.keyDown(document, { code: "ArrowUp", key: "ArrowUp" });
  await waitFor(() =>
    expect((second as HTMLElement).style.transform).toContain(
      "translate3d(0px, -100px",
    ),
  );
  fireEvent.keyDown(document, { code: "Space", key: " " });
  await waitFor(() =>
    expect(mocks.reorder).toHaveBeenCalledWith("experts", "media", [
      "two",
      "one",
    ]),
  );
  await screen.findByRole("alert");
  expect(mocks.changed).not.toHaveBeenCalled();
  expect(
    Array.from(
      document.querySelectorAll(".shared-category-child .shared-category-name"),
    ).map((element) => element.textContent),
  ).toEqual(["第一类", "第二类"]);
});
