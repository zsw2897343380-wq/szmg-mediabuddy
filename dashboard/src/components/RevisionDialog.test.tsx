import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import RevisionDialog from "./RevisionDialog";
const mock = vi.hoisted(() => ({
  save: vi.fn(),
  history: vi.fn(),
  file: vi.fn(),
}));
vi.mock("../api/modules/versions", () => ({ revisions: () => mock }));
vi.mock("../hooks/useServerTimezone", () => ({
  useServerTimezone: () => "UTC",
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (s: string) => s }),
}));
it("previews edits and commits against the loaded head", async () => {
  mock.history.mockResolvedValue({
    name: "稿件.md",
    editable: true,
    text: true,
    versions: [{ version_id: "v1", revision: 1, created_at: 1 }],
  });
  mock.file.mockResolvedValue({
    arrayBuffer: async () => new TextEncoder().encode("old").buffer,
  });
  const changed = vi.fn();
  render(<RevisionDialog id="f" close={vi.fn()} changed={changed} />);
  fireEvent.change(await screen.findByLabelText("revision.edit"), {
    target: { value: "new" },
  });
  fireEvent.click(screen.getByText("revision.preview"));
  expect(screen.getByText("new")).toBeTruthy();
  fireEvent.click(screen.getByText("revision.save"));
  await waitFor(() => expect(changed).toHaveBeenCalled());
  expect(mock.save).toHaveBeenCalledWith({ base: "v1", text: "new", note: "" });
});
it("renders read-only for viewers", async () => {
  mock.history.mockResolvedValue({
    name: "稿件.md",
    editable: false,
    text: true,
    versions: [{ version_id: "v1", revision: 1, created_at: 1 }],
  });
  mock.file.mockResolvedValue({
    arrayBuffer: async () => new TextEncoder().encode("private").buffer,
  });
  render(<RevisionDialog id="f" close={vi.fn()} changed={vi.fn()} />);
  await screen.findByText("private");
  expect(screen.queryByLabelText("revision.edit")).toBeNull();
});
