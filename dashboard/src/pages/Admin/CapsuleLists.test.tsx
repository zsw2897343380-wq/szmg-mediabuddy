import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import CapsuleLists from "./CapsuleLists";
import { listsApi } from "../../api/modules/capsuleLists";

const translate = vi.hoisted(() => (key: string) => key);
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: translate }) }));
vi.mock("../../hooks/useServerTimezone", () => ({
  useServerTimezone: () => "Asia/Shanghai",
}));
vi.mock("../../api/modules/capsuleLists", () => ({
  listsApi: {
    page: vi.fn(async () => ({
      total: 1,
      items: [{ member_id: "member", mobile: "138****8000" }],
    })),
    history: vi.fn(async () => []),
    upload: vi.fn(async () => "job"),
    confirm: vi.fn(),
  },
}));

it("opens masked members and previews a spreadsheet without committing stale changes", async () => {
  const list = {
    whitelist_id: "list",
    name: "Editorial",
    enabled: true,
    total: 1,
    revision: 2,
    published: [],
    draft: [],
  };
  const refresh = vi.fn(async () => {});
  const view = render(<CapsuleLists lists={[list]} refresh={refresh} />);
  fireEvent.click(screen.getByText("audience.manage"));
  expect(await screen.findByText("138****8000")).toBeVisible();
  vi.mocked(listsApi.history).mockResolvedValue([
    {
      import_id: "job",
      created_at: 1700000000,
      operation: "add",
      revision: 2,
      status: "preview",
      progress: 100,
      summary: { added: 10, duplicate: 1 },
    },
  ]);
  const file = new File(["stub"], "team.xlsx");
  fireEvent.change(document.querySelector('input[type="file"]')!, {
    target: { files: [file] },
  });
  expect(await screen.findByText("audience.confirm")).toBeVisible();
  expect(listsApi.upload).toHaveBeenCalledWith(
    "list",
    file,
    "add",
    expect.any(Function),
  );
  expect(screen.getByText("audience.issues")).toBeVisible();
  view.rerender(
    <CapsuleLists lists={[{ ...list, revision: 3 }]} refresh={refresh} />,
  );
  expect(screen.getByText("audience.confirm").closest("button")).toBeDisabled();
  expect(listsApi.confirm).not.toHaveBeenCalled();
});
