import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LibraryItem } from "../../api/modules/library";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  createFolder: vi.fn(),
  upload: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  file: vi.fn(),
  uploadChat: vi.fn(),
  stage: vi.fn(),
  navigate: vi.fn(),
  active: vi.fn(),
  t: (key: string, options?: Record<string, unknown>) =>
    options?.name ? `${key}: ${String(options.name)}` : key,
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: mocks.t }) }));
vi.mock("../../api/modules/library", () => ({ libraryApi: mocks }));
vi.mock("../../api/modules/upload", () => ({ uploadFile: mocks.uploadChat }));
vi.mock("../Chat/hooks/chatStore", () => ({
  setPendingPrefillAttachments: mocks.stage,
}));
vi.mock("react-router-dom", () => ({ useNavigate: () => mocks.navigate }));
vi.mock("../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ id: 1 }),
}));
vi.mock("../../hooks/useServerTimezone", () => ({
  useServerTimezone: () => "Asia/Shanghai",
}));
vi.mock("../../context/AgentContext", () => ({
  useAgent: () => ({
    setActiveAgent: mocks.active,
    agents: [
      { agent_id: "mine", name: "My assistant", state: "running", user_id: 1 },
      {
        agent_id: "other",
        name: "Other assistant",
        state: "running",
        user_id: 2,
      },
      {
        agent_id: "remote",
        name: "Remote assistant",
        state: "running",
        user_id: 1,
        bridge: true,
      },
      {
        agent_id: "stopped",
        name: "Stopped assistant",
        state: "stopped",
        user_id: 1,
      },
    ],
  }),
}));
vi.mock("../../layouts/PageShell", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock("./LibraryPreview", () => ({ default: () => <div>preview</div> }));
vi.mock("antd", async (importOriginal) => {
  const actual = await importOriginal<typeof import("antd")>();
  return {
    ...actual,
    Select: ({
      id,
      value,
      onChange,
      options,
    }: {
      id: string;
      value?: string;
      onChange: (id: string) => void;
      options: { value: string; label: string }[];
    }) => (
      <select
        id={id}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="" />
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    ),
  };
});
import LibraryPage from "./index";

const folder: LibraryItem = {
  id: "folder",
  name: "Projects",
  kind: "folder",
  parent_id: null,
  mime_type: "",
  size_bytes: 0,
  favorite: false,
  created_at: 1,
  updated_at: 1,
};
const file: LibraryItem = {
  ...folder,
  id: "file",
  name: "notes.txt",
  kind: "file",
  mime_type: "text/plain",
  size_bytes: 10,
};
const listing = (
  items: LibraryItem[],
  breadcrumbs: { id: string; name: string }[] = [],
) => ({ items, breadcrumbs, total: items.length });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.list.mockResolvedValue(listing([folder, file]));
  mocks.createFolder.mockResolvedValue(folder);
  mocks.upload.mockResolvedValue(file);
  mocks.update.mockResolvedValue(file);
  mocks.remove.mockResolvedValue(undefined);
  mocks.file.mockResolvedValue(new Blob(["notes"], { type: "text/plain" }));
  mocks.uploadChat.mockResolvedValue({
    filename: "notes.txt",
    media_type: "text/plain",
    path: "inbound/notes.txt",
    workspace_path: "/agent-workspace/inbound/notes.txt",
    url: "/legacy/notes.txt",
    access_url: "/attachment/notes.txt",
  });
});

async function menu(name: string) {
  fireEvent.click(
    await screen.findByRole("button", { name: `library.itemActions: ${name}` }),
  );
}

describe("personal library", () => {
  it("browses folders and uploads into the selected folder", async () => {
    render(<LibraryPage />);
    await screen.findByRole("button", { name: "Projects" });
    mocks.list.mockResolvedValue(
      listing([file], [{ id: "folder", name: "Projects" }]),
    );
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ parent_id: "folder" }),
        expect.any(AbortSignal),
      ),
    );
    expect(
      await screen.findByRole("button", { name: "Projects" }),
    ).toHaveAttribute("aria-current", "page");
    const uploadFile = new window.File(["notes"], "new.txt", {
      type: "text/plain",
    });
    fireEvent.change(screen.getByLabelText("library.upload"), {
      target: { files: [uploadFile] },
    });
    await waitFor(() =>
      expect(mocks.upload).toHaveBeenCalledWith(
        uploadFile,
        "folder",
        expect.any(Function),
      ),
    );
  });

  it("searches globally and ignores a stale directory response", async () => {
    let finish: (value: ReturnType<typeof listing>) => void = () => undefined;
    mocks.list.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(<LibraryPage />);
    mocks.list.mockResolvedValue(listing([file]));
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "notes" },
    });
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: "notes", offset: 0 }),
        expect.any(AbortSignal),
      ),
    );
    await screen.findByRole("button", { name: "notes.txt" });
    finish(listing([folder]));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Projects" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("favorites a file and supports the global favorite view", async () => {
    render(<LibraryPage />);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "library.favoriteItem: notes.txt",
      }),
    );
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith("file", { favorite: true }),
    );
    fireEvent.click(screen.getByRole("button", { name: "library.favorites" }));
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ favorite: true, parent_id: null }),
        expect.any(AbortSignal),
      ),
    );
  });

  it("requires confirmation before recursively deleting a folder", async () => {
    render(<LibraryPage />);
    await menu("Projects");
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "library.delete" }),
    );
    expect(mocks.remove).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("library.deleteFolderConfirm: Projects"),
    ).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "library.delete" }),
    );
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith("folder"));
  });

  it("requires an explicit owned running local assistant and stages the file without sending", async () => {
    render(<LibraryPage />);
    await menu("notes.txt");
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "library.addToChat" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("button", { name: "library.addToChat" }),
    ).toBeDisabled();
    expect(
      within(dialog).queryByText("Other assistant"),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByText("Remote assistant"),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByText("Stopped assistant"),
    ).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("library.chooseAgent"), {
      target: { value: "mine" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "library.addToChat" }),
    );
    await waitFor(() =>
      expect(mocks.stage).toHaveBeenCalledWith(
        [
          {
            url: "/attachment/notes.txt",
            filename: "notes.txt",
            mediaType: "text/plain",
            workspacePath: "inbound/notes.txt",
            kind: "file",
          },
        ],
        "mine",
      ),
    );
    expect(mocks.uploadChat).toHaveBeenCalledWith(
      "mine",
      expect.any(window.File),
    );
    expect(mocks.navigate).toHaveBeenCalledWith("/chat/mine", {
      state: { newChat: true },
    });
  });

  it("keeps an upload error visible after refreshing partial results", async () => {
    mocks.upload.mockRejectedValue(new Error("upload unavailable"));
    render(<LibraryPage />);
    await screen.findByRole("button", { name: "notes.txt" });
    fireEvent.change(screen.getByLabelText("library.upload"), {
      target: { files: [new window.File(["x"], "x.txt")] },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "upload unavailable",
    );
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("alert")).toHaveTextContent("upload unavailable");
  });

  it("retries failed directory loading", async () => {
    mocks.list.mockRejectedValueOnce(new Error("offline"));
    render(<LibraryPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("offline");
    fireEvent.click(screen.getByRole("button", { name: "library.retry" }));
    expect(
      await screen.findByRole("button", { name: "notes.txt" }),
    ).toBeInTheDocument();
  });
});
