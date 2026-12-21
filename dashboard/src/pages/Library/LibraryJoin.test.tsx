import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { it, expect, vi } from "vitest";
import LibraryJoin from "./LibraryJoin";

const api = vi.hoisted(() => ({ previewLink: vi.fn(), acceptLink: vi.fn() }));
vi.mock("../../api/modules/library", () => ({ libraryApi: api }));
vi.mock("../../hooks/useServerTimezone", () => ({
  useServerTimezone: () => "Asia/Shanghai",
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
function Destination() {
  const { state, hash } = useLocation();
  return (
    <p>
      {state?.libraryInvitation.id}
      {hash}
    </p>
  );
}
function mount() {
  render(
    <MemoryRouter initialEntries={["/library/join/abc#invite"]}>
      <Routes>
        <Route path="/library/join/:itemId" element={<LibraryJoin />} />
        <Route path="/library" element={<Destination />} />
      </Routes>
    </MemoryRouter>,
  );
}
it("previews without joining, then opens the accepted item without its link token", async () => {
  api.previewLink.mockResolvedValue({
    name: "Newsroom",
    is_space: true,
    permission: "editor",
    inviter: "Alice",
    expires_at: 2000000000,
  });
  api.acceptLink.mockResolvedValue({ item: { id: "accepted-space" } });
  mount();
  expect(await screen.findByText("Newsroom")).toBeVisible();
  expect(api.acceptLink).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("libraryAccess.accept"));
  await waitFor(() =>
    expect(api.acceptLink).toHaveBeenCalledWith("abc", "invite"),
  );
  expect(await screen.findByText("accepted-space")).toBeVisible();
});
it("does not offer acceptance when the invitation is expired", async () => {
  api.previewLink.mockRejectedValue(new Error("gone"));
  mount();
  expect(await screen.findByText("libraryAccess.invalid")).toBeVisible();
  expect(screen.queryByText("libraryAccess.accept")).toBeNull();
});
