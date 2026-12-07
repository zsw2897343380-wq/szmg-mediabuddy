import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import FileStoragePage from "./index";

const mocks = vi.hoisted(() => ({
  configs: vi.fn(),
  create: vi.fn(),
  activate: vi.fn(),
  files: vi.fn(),
  download: vi.fn(),
  t: (key: string) => key,
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: mocks.t }) }));
vi.mock("../../../api/modules/fileStorage", () => ({ fileStorageApi: mocks }));
vi.mock("../../../components/DocumentPreviewCore", () => ({
  default: () => <div>document preview</div>,
}));
vi.mock("../../../hooks/useServerTimezone", () => ({
  useServerTimezone: () => "Asia/Shanghai",
}));
vi.mock("../../../layouts/PageShell", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.configs.mockResolvedValue({
    active_id: "local",
    items: [
      { id: "local", name: "Default local", mode: "local", prefix: "octop" },
      { id: "other", name: "Other local", mode: "local", prefix: "other" },
    ],
  });
  mocks.files.mockResolvedValue({ items: [], total: 0 });
  mocks.create.mockResolvedValue({ id: "new" });
  mocks.activate.mockResolvedValue(undefined);
});

it("creates a local profile without activating it implicitly", async () => {
  render(<FileStoragePage view="configs" />);
  await screen.findByText("Default local");
  fireEvent.click(screen.getByRole("button", { name: "fileStorage.add" }));
  fireEvent.change(screen.getByLabelText("fileStorage.name"), {
    target: { value: "Archive" },
  });
  fireEvent.click(screen.getByRole("button", { name: "fileStorage.save" }));
  await waitFor(() =>
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Archive", mode: "local" }),
    ),
  );
  expect(mocks.activate).not.toHaveBeenCalled();
  await screen.findByRole("status");
});

it("switches only when the administrator clicks activate", async () => {
  render(<FileStoragePage view="configs" />);
  await screen.findByText("Other local");
  const buttons = screen.getAllByRole("button", {
    name: "fileStorage.activate",
  });
  expect(buttons[0]).toBeDisabled();
  expect(mocks.activate).not.toHaveBeenCalled();
  fireEvent.click(buttons[1]);
  await waitFor(() => expect(mocks.activate).toHaveBeenCalledWith("other"));
  await screen.findByRole("status");
});

it("submits the file search and renders the filtered inventory", async () => {
  render(<FileStoragePage view="files" />);
  await waitFor(() => expect(mocks.files).toHaveBeenCalled());
  mocks.files.mockResolvedValue({
    items: [
      {
        id: "one",
        name: "report.txt",
        config_id: "local",
        owner_user_id: 1,
        size_bytes: 12,
        source: "library",
        created_at: 1,
      },
    ],
    total: 1,
  });
  const search = screen.getByRole("searchbox", { name: "fileStorage.search" });
  fireEvent.change(search, { target: { value: "report" } });
  fireEvent.keyDown(search, { key: "Enter", code: "Enter", keyCode: 13 });
  await waitFor(() =>
    expect(mocks.files).toHaveBeenLastCalledWith(
      "report",
      undefined,
      1,
      expect.any(AbortSignal),
    ),
  );
  expect(await screen.findByText("report.txt")).toBeInTheDocument();
});

it("opens configuration inside the file list", async () => {
  render(<FileStoragePage view="files" />);
  fireEvent.click(
    screen.getByRole("button", { name: "fileStorage.configTitle" }),
  );
  expect(await screen.findByText("Default local")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "fileStorage.add" }),
  ).toBeInTheDocument();
});

it("previews stored HTML as inert text using the file's recorded identity", async () => {
  const source = '<script>alert("unsafe")</script>';
  mocks.files.mockResolvedValue({
    items: [
      {
        id: "html",
        name: "example.html",
        mime_type: "text/html",
        config_id: "local",
        size_bytes: 31,
        created_at: 1,
      },
    ],
    total: 1,
  });
  mocks.download.mockResolvedValue({ text: async () => source });
  render(<FileStoragePage view="files" />);
  fireEvent.click(
    await screen.findByRole("button", { name: "fileStorage.preview" }),
  );
  expect(await screen.findByText(source)).toBeInTheDocument();
  expect(mocks.download).toHaveBeenCalledWith(
    "html",
    expect.any(AbortSignal),
    undefined,
  );
  expect(document.querySelector("script")).toBeNull();
});
