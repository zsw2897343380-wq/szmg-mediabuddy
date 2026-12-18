import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import OrganizeFiles from "./OrganizeFiles";
import type { LibraryItem } from "../api/modules/library";
const api = vi.hoisted(() => ({ preview: vi.fn(), apply: vi.fn() }));
vi.mock("../api/modules/library", () => ({ filingApi: api }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (s: string) => s }),
}));
it("reviews metadata before moving and retries only the failed file", async () => {
  api.preview.mockImplementation(async (id: string) => ({
    summary: id,
    topic: "water",
    tags: "ports",
    folders: [],
    parent: null,
    target: null,
    duplicates: [],
  }));
  api.apply
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(undefined);
  const items = ["a", "b"].map(
    (id) => ({ id, name: id + ".md", can_manage: true }) as LibraryItem,
  );
  render(<OrganizeFiles items={items} refresh={vi.fn()} />);
  fireEvent.click(screen.getByText("revision.organize"));
  const first = await screen.findByDisplayValue("a");
  await screen.findByDisplayValue("b");
  expect(api.apply).not.toHaveBeenCalled();
  fireEvent.change(first, { target: { value: "updated" } });
  fireEvent.click(screen.getByText("revision.fileNow"));
  await screen.findByText("revision.retry");
  expect(api.apply.mock.calls[0][1].summary).toBe("updated");
  fireEvent.click(screen.getByText("revision.retry"));
  await waitFor(() =>
    expect(api.apply.mock.calls.map((args) => args[0])).toEqual([
      "a",
      "b",
      "b",
    ]),
  );
});
