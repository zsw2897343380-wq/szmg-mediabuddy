import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import DraftDiscussion from "./DraftDiscussion";
import Discussion from "./Discussion";
const api = vi.hoisted(() => ({
  list: vi.fn(),
  post: vi.fn(),
  resolve: vi.fn(),
}));
vi.mock("../../api/modules/discussions", () => ({ discussions: () => api }));
vi.mock("../../hooks/useServerTimezone", () => ({
  useServerTimezone: () => "UTC",
}));
const root = {
  comment_id: "start",
  body: "First",
  author: "writer",
  created_at: 1700000000,
  mentions: ["chief"],
  can_resolve: true,
};
const state = { writable: true, comments: [root], members: [], paragraphs: [] };
it("replies to a thread and resolves it", async () => {
  api.list.mockResolvedValue(state);
  render(<Discussion project="p" />);
  expect(await screen.findByText("@chief")).toBeVisible();
  const draft = screen.getByRole("textbox", { name: "discussion.prompt" });
  fireEvent.change(draft, { target: { value: "Unsent draft" } });
  fireEvent.click(screen.getByRole("button", { name: "discussion.reply" }));
  fireEvent.change(screen.getByRole("textbox", { name: "discussion.reply" }), {
    target: { value: "Respond" },
  });
  fireEvent.click(screen.getByRole("button", { name: "discussion.reply" }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      "Respond",
      [],
      undefined,
      "start",
      undefined,
    ),
  );
  expect(draft).toHaveValue("Unsent draft");
  fireEvent.click(
    await screen.findByRole("button", { name: "discussion.resolve" }),
  );
  await waitFor(() => expect(api.resolve).toHaveBeenCalledWith("start", true));
});
it("renders read-only replies without a composer", async () => {
  api.list.mockResolvedValue({
    ...state,
    writable: false,
    comments: [
      { ...root, can_resolve: false },
      {
        ...root,
        parent_id: "start",
        comment_id: "reply",
        body: "Second",
        can_resolve: false,
      },
    ],
  });
  render(<Discussion project="p" />);
  expect(await screen.findByText("Second")).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "discussion.reply" })).toBeNull();
});

vi.mock("../../api/modules/versions", () => ({
  revisions: () => ({
    history: async () => ({
      versions: [
        { version_id: "v2", revision: 2, created_at: 1700000001 },
        { version_id: "v1", revision: 1, created_at: 1700000000 },
      ],
    }),
  }),
}));
it("keeps review comments on the submitted version and posts a paragraph", async () => {
  api.list.mockResolvedValue({
    ...state,
    paragraphs: ["First line", "Second line"],
    text: "First line\nSecond line",
  });
  render(
    <DraftDiscussion project="p" asset="a" name="draft.md" version="v1" />,
  );
  fireEvent.click(screen.getByRole("button", { name: "discussion.draft" }));
  expect(
    await screen.findByRole("combobox", { name: "discussion.version" }),
  ).toBeDisabled();
  expect(screen.getByText(/V1 ·/)).toBeVisible();
  fireEvent.mouseDown(
    await screen.findByRole("combobox", { name: "discussion.whole" }),
  );
  expect(screen.getByText("First line Second line")).toBeVisible();
  fireEvent.click(
    await screen.findByText(/discussion.paragraph · Second line/),
  );
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "check paragraph" },
  });
  fireEvent.click(screen.getByRole("button", { name: "discussion.post" }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      "check paragraph",
      [],
      undefined,
      undefined,
      2,
    ),
  );
});

it("anchors a cross-line selection after an emoji and submits a standalone mark", async () => {
  api.list.mockResolvedValue({ ...state, text: "甲😀第一段\n第二段尾" });
  render(<Discussion review kind="version" project="p" target="v1" />);
  const paper = await screen.findByText("甲😀第一段 第二段尾");
  const range = document.createRange();
  range.setStart(paper.firstChild!, 3);
  range.setEnd(paper.firstChild!, 10);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  fireEvent.mouseUp(paper);
  fireEvent.click(screen.getByLabelText("discussion.red"));
  fireEvent.click(screen.getByLabelText("discussion.underline"));
  fireEvent.click(screen.getByText("discussion.comment"));
  expect(screen.getByRole("textbox")).toHaveFocus();
  fireEvent.click(screen.getByText("discussion.saveMark"));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      "",
      [],
      undefined,
      undefined,
      undefined,
      {
        start: 3,
        end: 10,
        exact: "第一段\n第二段",
        color: "red",
        style: "underline",
      },
    ),
  );
});

it("cycles overlapping highlights, jumps from a quote and leaves stale quotes unlinked", async () => {
  const anchor = {
    start: 0,
    end: 2,
    exact: "甲乙",
    style: "highlight",
    color: "yellow",
  };
  api.list.mockResolvedValue({
    ...state,
    writable: false,
    text: "甲乙丙",
    comments: [
      { ...root, anchor },
      {
        ...root,
        comment_id: "b",
        anchor: { ...anchor, start: 1, end: 3, exact: "乙丙" },
      },
      { ...root, comment_id: "c", anchor: { ...anchor, exact: "已变更" } },
    ],
  });
  render(<Discussion review kind="version" project="p" target="v1" />);
  const middle = await screen.findByText("乙");
  expect(screen.getByText(/discussion.detached/)).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
  fireEvent.click(middle);
  const quote = screen.getByRole("button", { name: "乙丙" });
  expect(quote.closest("article")).toHaveAttribute("data-active", "true");
  fireEvent.click(middle);
  expect(quote.closest("article")).toHaveAttribute("data-active", "false");
  fireEvent.click(quote);
  expect(screen.getByText("丙")).toHaveAttribute("data-active", "true");
});

it("filters resolved marks and reopens the selected thread", async () => {
  api.list.mockResolvedValue({
    ...state,
    text: "文章",
    comments: [
      root,
      {
        ...root,
        comment_id: "closed",
        resolved_by: "chief",
        body: "Archived",
        anchor: {
          start: 0,
          end: 1,
          exact: "文",
          color: "blue",
          style: "highlight",
        },
      },
    ],
  });
  render(<Discussion review kind="version" project="p" target="v1" />);
  expect(await screen.findByText("Archived")).toBeVisible();
  fireEvent.click(screen.getByText("discussion.open"));
  expect(screen.queryByText("Archived")).toBeNull();
  expect(screen.getByText("文章")).toBeVisible();
  fireEvent.click(screen.getByText("discussion.closed"));
  expect(screen.queryByText("First")).toBeNull();
  fireEvent.click(screen.getByText("discussion.reopen"));
  await waitFor(() =>
    expect(api.resolve).toHaveBeenCalledWith("closed", false),
  );
});
