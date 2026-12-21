import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import TaskWork from "./TaskWork";
import AssetActions from "./AssetActions";
import type { OctopThread } from "../../api/modules/octopThreads";
const mock = vi.hoisted(() => ({
  get: vi.fn(),
  change: vi.fn(),
  review: vi.fn(),
  place: vi.fn(),
  file: vi.fn(),
}));
vi.mock("../../api/modules/projectWork", () => ({ taskWorkApi: mock }));
vi.mock("../../api/modules/projectLibrary", () => ({
  projectLibraryApi: mock,
}));
vi.mock("../../api/modules/versions", () => ({ revisions: () => mock }));
vi.mock("../../hooks/useServerTimezone", () => ({
  useServerTimezone: () => "UTC",
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
const state = {
  revision: 2,
  lead: 2,
  author: 1,
  collaborators: [],
  members: [
    { user_id: 1, username: "chief", role: "owner" },
    { user_id: 2, username: "writer", role: "editor" },
  ],
  brief: "morning edition",
  events: [],
  files: [],
  reviewers: [],
  reviews: [],
};
async function show(props: object) {
  mock.get.mockResolvedValue({ ...state, ...props });
  render(
    <TaskWork
      project="p"
      thread={{ thread_id: "t", title: "Report" } as OctopThread}
      refresh={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByText("projectWork.work"));
  await screen.findByDisplayValue("morning edition");
}
it("preserves the current directory on folder creation", async () => {
  const changed = vi.fn();
  render(<AssetActions project="p" parent="sub" changed={changed} />);
  fireEvent.click(screen.getByText("projectWork.folder"));
  fireEvent.change(await screen.findByRole("textbox"), {
    target: { value: "New" },
  });
  fireEvent.click(screen.getByText("projectWork.save"));
  await waitFor(() => expect(changed).toHaveBeenCalled());
  expect(mock.place).toHaveBeenCalledWith("p", "New", "sub", undefined);
});
it("does not expose assignment or editing to read-only recipients", async () => {
  await show({ can_edit: false, can_assign: false });
  expect(screen.queryByText("projectWork.assign")).toBeNull();
  expect(screen.queryByText("projectWork.saveBrief")).toBeNull();
  expect(screen.getByText("projectWork.readonly")).toBeTruthy();
});
it("edits the task brief using the current revision", async () => {
  await show({ can_edit: true });
  fireEvent.change(screen.getByDisplayValue("morning edition"), {
    target: { value: "evening edition" },
  });
  fireEvent.click(screen.getByText("projectWork.saveBrief"));
  await waitFor(() =>
    expect(mock.change).toHaveBeenCalledWith(
      "p",
      "t",
      expect.objectContaining({
        action: "brief",
        revision: 2,
        note: "evening edition",
      }),
    ),
  );
});
it("displays the exact submitted version and requires feedback before returning it", async () => {
  await show({
    can_review: true,
    reviews: [
      {
        action: "submit",
        revision: 2,
        number: 3,
        reviewer: 1,
        name: "story.md",
        asset_id: "a",
        version_id: "v3",
        created_at: 123,
      },
    ],
  });
  fireEvent.click(screen.getByText("projectWork.review"));
  const button = (await screen.findByText("projectWork.return")).closest(
    "button",
  )!;
  expect(button.disabled).toBe(true);
  fireEvent.change(screen.getByPlaceholderText("projectWork.reviewNote"), {
    target: { value: "check attribution" },
  });
  expect(button.disabled).toBe(false);
  mock.file.mockResolvedValue({ text: async () => "Third revision" });
  fireEvent.click(screen.getByText("projectWork.read"));
  await screen.findByText("Third revision");
  expect(mock.file).toHaveBeenCalledWith("v3");
});
