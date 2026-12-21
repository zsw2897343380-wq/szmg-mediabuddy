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
  fireEvent.click(await screen.findByText(/Second line/));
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
