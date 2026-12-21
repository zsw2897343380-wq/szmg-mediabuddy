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
  projectId: undefined as string | undefined,
  list: vi.fn(),
  createFolder: vi.fn(),
  createDocument: vi.fn(),
  upload: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  restore: vi.fn(),
  purge: vi.fn(),
  file: vi.fn(),
  usage: vi.fn(),
  visit: vi.fn(),
  createSpace: vi.fn(),
  candidates: vi.fn(),
  groups: vi.fn(),
  changeGroup: vi.fn(),
  linkStatus: vi.fn(),
  createLink: vi.fn(),
  revokeLink: vi.fn(),
  shares: vi.fn(),
  share: vi.fn(),
  unshare: vi.fn(),
  move: vi.fn(),
  artifacts: vi.fn(),
  importArtifact: vi.fn(),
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
vi.mock("react-router-dom", () => ({
  useLocation: () => ({ state: { projectId: mocks.projectId } }),
  useNavigate: () => mocks.navigate,
}));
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
      {
        agent_id: "mine",
        name: "My assistant",
        kind: "project",
        state: "running",
        user_id: 1,
      },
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
      "aria-label": ariaLabel,
      disabled,
    }: {
      id: string;
      value?: string;
      onChange: (id: string) => void;
      options: { value: string; label: string }[];
      "aria-label"?: string;
      disabled?: boolean;
    }) => (
      <select
        id={id}
        aria-label={ariaLabel}
        disabled={disabled}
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
  owner_name: "Alice",
  parent_name: "",
  accessed_at: 1,
  is_space: false,
  can_edit: true,
  can_manage: true,
  can_delete: true,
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
) => ({ items, breadcrumbs, total: items.length, can_write: true });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.projectId = undefined;
  mocks.list.mockResolvedValue(listing([folder, file]));
  mocks.createFolder.mockResolvedValue(folder);
  mocks.upload.mockResolvedValue(file);
  mocks.update.mockResolvedValue(file);
  mocks.remove.mockResolvedValue(undefined);
  mocks.file.mockResolvedValue(new Blob(["notes"], { type: "text/plain" }));
  mocks.usage.mockResolvedValue({
    used_bytes: 10,
    file_count: 1,
    folder_count: 1,
  });
  mocks.visit.mockResolvedValue(undefined);
  mocks.createSpace.mockResolvedValue({ ...folder, is_space: true });
  mocks.candidates.mockResolvedValue([
    { username: "bob", display_name: "Bob Lee" },
  ]);
  mocks.shares.mockResolvedValue([]);
  mocks.share.mockResolvedValue([
    {
      source_id: "file",
      source_name: "brief",
      user_id: 2,
      username: "bob",
      display_name: null,
      permission: "viewer",
    },
  ]);
  mocks.unshare.mockResolvedValue(undefined);
  mocks.move.mockResolvedValue(file);
  mocks.artifacts.mockResolvedValue({
    path: ".",
    items: [
      { path: "result.txt", name: "result.txt", is_dir: false, size_bytes: 5 },
    ],
  });
  mocks.importArtifact.mockResolvedValue(file);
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
  it("only offers restore and confirmed permanent deletion in trash", async () => {
    render(<LibraryPage />);
    await screen.findByRole("button", { name: "Projects" });
    mocks.list.mockResolvedValue(listing([{ ...file, deleted_at: 123 }]));
    fireEvent.click(screen.getByRole("button", { name: "library.trash" }));
    const purge = await screen.findByRole("button", {
      name: "library.purgeItem: notes.txt",
    });
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "library.itemActions: notes.txt" }),
    ).toBeNull();
    fireEvent.click(purge);
    expect(mocks.purge).not.toHaveBeenCalled();
    const modal = await screen.findByRole("dialog");
    fireEvent.click(
      within(modal).getByRole("button", { name: "library.purge" }),
    );
    await waitFor(() => expect(mocks.purge).toHaveBeenCalledWith("file"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(
      await screen.findByRole("button", {
        name: "library.restoreItem: notes.txt",
      }),
    );
    const restore = await screen.findByRole("dialog");
    fireEvent.click(
      within(restore).getByRole("button", { name: "library.restore" }),
    );
    await waitFor(() => expect(mocks.restore).toHaveBeenCalledWith("file"));
  });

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
    fireEvent.click(screen.getByRole("button", { name: "library.search" }));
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
        expect.objectContaining({ view: "favorites", parent_id: null }),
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

  it("passes stable document IDs to a project without reuploading", async () => {
    mocks.projectId = "mine";
    render(<LibraryPage />);
    fireEvent.click(
      await screen.findByLabelText("library.selectFile: notes.txt"),
    );
    fireEvent.click(screen.getByRole("button", { name: "library.addToChat" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByLabelText("library.asReference"));
    fireEvent.click(
      within(dialog).getByRole("button", { name: "library.addToChat" }),
    );
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith("/chat/mine", {
        state: {
          newChat: true,
          librarySources: {
            userId: 1,
            sources: [{ id: "file", name: "notes.txt" }],
          },
        },
      }),
    );
    expect(mocks.file).not.toHaveBeenCalled();
    expect(mocks.uploadChat).not.toHaveBeenCalled();
  });
  it("keeps selections across folders and stages them in order for an eligible project", async () => {
    mocks.projectId = "mine";
    mocks.list
      .mockResolvedValueOnce(listing([folder, file]))
      .mockResolvedValue(listing([{ ...file, id: "two", name: "brief.txt" }]));
    render(<LibraryPage />);
    fireEvent.click(
      await screen.findByLabelText("library.selectFile: notes.txt"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    fireEvent.click(
      await screen.findByLabelText("library.selectFile: brief.txt"),
    );
    expect(screen.getByLabelText("library.deselect: notes.txt")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "library.addToChat" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("library.chooseAgent")).toHaveValue(
      "mine",
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "library.addToChat" }),
    );
    await waitFor(() => expect(mocks.stage).toHaveBeenCalledTimes(1));
    expect(mocks.file.mock.calls.map((call) => call[0])).toEqual([
      "file",
      "two",
    ]);
    expect(mocks.stage.mock.calls[0][0]).toHaveLength(2);
    expect(mocks.navigate).toHaveBeenCalledWith("/chat/mine", {
      state: { newChat: true },
    });
  });
  it("does not stage partial results or navigate after a failed upload", async () => {
    mocks.projectId = "mine";
    mocks.list.mockResolvedValue(
      listing([file, { ...file, id: "two", name: "brief.txt" }]),
    );
    mocks.uploadChat
      .mockResolvedValueOnce({
        filename: "notes.txt",
        media_type: "text/plain",
        url: "/notes",
      })
      .mockRejectedValueOnce(new Error("second upload failed"));
    render(<LibraryPage />);
    fireEvent.click(
      await screen.findByLabelText("library.selectFile: notes.txt"),
    );
    fireEvent.click(screen.getByLabelText("library.selectFile: brief.txt"));
    fireEvent.click(screen.getByRole("button", { name: "library.addToChat" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "library.addToChat" }),
    );
    await within(dialog).findByRole("alert");
    expect(mocks.stage).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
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

  it("switches recent/shared scopes and sends server-side type and sort filters", async () => {
    render(<LibraryPage />);
    await screen.findByRole("button", { name: "notes.txt" });
    expect(mocks.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ view: "recent", sort: "accessed" }),
      expect.any(AbortSignal),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "library.sharedWithMe" }),
    );
    fireEvent.change(screen.getByLabelText("library.fileType"), {
      target: { value: "document" },
    });
    fireEvent.change(screen.getByLabelText("library.sort"), {
      target: { value: "updated" },
    });
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({
          view: "shared",
          file_type: "document",
          sort: "updated",
          parent_id: null,
        }),
        expect.any(AbortSignal),
      ),
    );
    expect(
      within(screen.getByText("library.storageUsage").parentElement!).getByText(
        "10 B",
      ),
    ).toBeInTheDocument();
  });

  it("keeps shared viewers from editing, sharing, moving, deleting or uploading", async () => {
    mocks.list.mockResolvedValue({
      ...listing([
        { ...file, can_edit: false, can_manage: false, can_delete: false },
      ]),
      can_write: false,
    });
    render(<LibraryPage />);
    await menu("notes.txt");
    expect(
      await screen.findByRole("menuitem", { name: "library.download" }),
    ).toBeInTheDocument();
    for (const action of ["rename", "share", "move", "delete"])
      expect(
        screen.queryByRole("menuitem", { name: `library.${action}` }),
      ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "library.create" }),
    ).toBeDisabled();
    expect(screen.getByLabelText("library.upload")).toBeDisabled();
  });

  it("lets the owner appoint a space admin and access the group picker", async () => {
    mocks.list.mockResolvedValue(
      listing([{ ...folder, is_space: true, can_share: true }]),
    );
    mocks.groups.mockResolvedValue({
      groups: [{ group_id: "desk", name: "News desk" }],
      grants: [],
    });
    mocks.changeGroup.mockResolvedValue({
      groups: [],
      grants: [
        {
          group_id: "desk",
          name: "News desk",
          permission: "viewer",
          enabled: true,
          source_id: "folder",
        },
      ],
    });
    render(<LibraryPage />);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "libraryAccess.manage Projects",
      }),
    );
    const dialog = within(await screen.findByRole("dialog"));
    expect(
      await dialog.findByRole("option", { name: "libraryAccess.admin" }),
    ).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("tab", { name: "libraryAccess.groups" }));
    fireEvent.change(await dialog.findByLabelText("libraryAccess.pickGroup"), {
      target: { value: "desk" },
    });
    fireEvent.click(
      dialog.getByRole("button", { name: "libraryAccess.grant" }),
    );
    await waitFor(() =>
      expect(mocks.changeGroup).toHaveBeenCalledWith(
        "folder",
        "desk",
        "viewer",
      ),
    );
    expect(await dialog.findByText("News desk")).toBeVisible();
  });
  it("offers space admins a link without offering promotion or ownership actions", async () => {
    mocks.list.mockResolvedValue(
      listing([
        {
          ...folder,
          is_space: true,
          can_share: true,
          can_manage: false,
          can_delete: false,
        },
      ]),
    );
    mocks.linkStatus.mockResolvedValue(null);
    mocks.createLink.mockResolvedValue({
      permission: "viewer",
      expires_at: 2000000000,
      token: "x".repeat(43),
    });
    mocks.revokeLink.mockResolvedValue(undefined);
    render(<LibraryPage />);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "libraryAccess.manage Projects",
      }),
    );
    const dialog = within(await screen.findByRole("dialog"));
    expect(
      dialog.queryByRole("option", { name: "libraryAccess.admin" }),
    ).toBeNull();
    fireEvent.click(dialog.getByRole("tab", { name: "libraryAccess.link" }));
    fireEvent.click(
      await dialog.findByRole("button", { name: "libraryAccess.create" }),
    );
    await waitFor(() =>
      expect(mocks.createLink).toHaveBeenCalledWith("folder", "viewer", 7),
    );
    const input = await dialog.findByRole("textbox", {
      name: "libraryAccess.link",
    });
    expect(input).toHaveValue(
      window.location.origin + "/library/join/folder#" + "x".repeat(43),
    );
    fireEvent.click(
      dialog.getByRole("button", { name: "libraryAccess.revoke" }),
    );
    expect(mocks.revokeLink).not.toHaveBeenCalled();
    fireEvent.click(
      await screen.findByRole("button", { name: "library.revoke" }),
    );
    await waitFor(() =>
      expect(mocks.revokeLink).toHaveBeenCalledWith("folder"),
    );
  });
  it("grants an existing account access and revokes it without affecting the owner", async () => {
    render(<LibraryPage />);
    await menu("notes.txt");
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "library.share" }),
    );
    const dialog = await screen.findByRole("dialog");
    const username = within(dialog).getByLabelText("library.shareUsername");
    await waitFor(() => expect(username).not.toBeDisabled());
    expect(
      within(dialog).getByRole("option", { name: "Bob Lee · bob" }),
    ).toBeInTheDocument();
    fireEvent.change(username, { target: { value: "bob" } });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "library.grantShare" }),
    );
    await waitFor(() =>
      expect(mocks.share).toHaveBeenCalledWith("file", "bob", "viewer"),
    );
    fireEvent.change(
      await within(dialog).findByLabelText("libraryAccess.role: bob"),
      { target: { value: "editor" } },
    );
    await waitFor(() =>
      expect(mocks.share).toHaveBeenCalledWith("file", "bob", "editor"),
    );
    fireEvent.click(
      await within(dialog).findByRole("button", {
        name: "library.revokeMember: bob",
      }),
    );
    expect(mocks.unshare).not.toHaveBeenCalled();
    fireEvent.click(
      await screen.findByRole("button", { name: "library.revoke" }),
    );
    await waitFor(() => expect(mocks.unshare).toHaveBeenCalledWith("file", 2));
    expect(
      await within(dialog).findByText("library.noShares"),
    ).toBeInTheDocument();
  });

  it("moves an owned file only after choosing a destination", async () => {
    render(<LibraryPage />);
    await menu("notes.txt");
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "library.move" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("button", { name: "library.moveHere" }),
    ).toBeDisabled();
    mocks.list.mockResolvedValue(
      listing([], [{ id: "folder", name: "Projects" }]),
    );
    fireEvent.click(
      await within(dialog).findByRole("button", { name: "Projects" }),
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "library.moveHere" }),
      ).not.toBeDisabled(),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "library.moveHere" }),
    );
    await waitFor(() =>
      expect(mocks.move).toHaveBeenCalledWith("file", "folder"),
    );
  });

  it("creates a team space and opens its actual folder", async () => {
    render(<LibraryPage />);
    await screen.findByRole("button", { name: "notes.txt" });
    fireEvent.click(screen.getByRole("button", { name: "library.teamSpaces" }));
    expect(screen.getByLabelText("library.upload")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "library.newSpace" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("library.name"), {
      target: { value: "Research team" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "library.save" }),
    );
    await waitFor(() =>
      expect(mocks.createSpace).toHaveBeenCalledWith("Research team"),
    );
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ view: "spaces", parent_id: "folder" }),
        expect.any(AbortSignal),
      ),
    );
  });

  it("creates an Office file via the selected menu entry", async () => {
    render(<LibraryPage />);
    await screen.findByRole("button", { name: "notes.txt" });
    fireEvent.click(screen.getByRole("button", { name: "library.create" }));
    fireEvent.click(await screen.findByText("library.xlsx"));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("library.name"), {
      target: { value: "Budget" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "library.save" }),
    );
    await waitFor(() =>
      expect(mocks.createDocument).toHaveBeenCalledWith("Budget", null, "xlsx"),
    );
  });
  it("creates a real Markdown document using the file upload API", async () => {
    render(<LibraryPage />);
    await screen.findByRole("button", { name: "notes.txt" });
    fireEvent.click(screen.getByRole("button", { name: "library.create" }));
    fireEvent.click(await screen.findByText("library.md"));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("library.name"), {
      target: { value: "Weekly notes" },
    });
    fireEvent.change(within(dialog).getByLabelText("library.documentContent"), {
      target: { value: "# Notes" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "library.save" }),
    );
    await waitFor(() =>
      expect(mocks.upload).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Weekly notes.md",
          size: 7,
          type: "text/markdown",
        }),
        null,
      ),
    );
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({
          view: "mine",
          parent_id: null,
          file_type: "all",
        }),
        expect.any(AbortSignal),
      ),
    );
  });

  it("shows successfully uploaded files after a partial failure in recent view", async () => {
    mocks.upload
      .mockResolvedValueOnce(file)
      .mockRejectedValueOnce(new Error("second file failed"));
    render(<LibraryPage />);
    await screen.findByRole("button", { name: "notes.txt" });
    fireEvent.change(screen.getByLabelText("library.upload"), {
      target: {
        files: [
          new window.File(["a"], "a.txt"),
          new window.File(["b"], "b.txt"),
        ],
      },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "second file failed",
    );
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({
          view: "mine",
          parent_id: null,
          file_type: "all",
        }),
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("second file failed");
  });

  it("imports an artifact using the explicitly selected owned running workspace", async () => {
    render(<LibraryPage />);
    await screen.findByRole("button", { name: "notes.txt" });
    fireEvent.click(
      screen.getByRole("button", { name: "library.localArtifacts" }),
    );
    const picker = screen.getByLabelText("library.artifactAgent");
    expect(
      within(picker).queryByText("Other assistant"),
    ).not.toBeInTheDocument();
    expect(
      within(picker).queryByText("Stopped assistant"),
    ).not.toBeInTheDocument();
    fireEvent.change(picker, { target: { value: "mine" } });
    const filter = screen.getByLabelText("library.taskSearch");
    await screen.findByRole("button", {
      name: "library.importNamed: result.txt",
    });
    fireEvent.change(filter, { target: { value: "absent" } });
    expect(
      screen.queryByRole("button", { name: "library.importNamed: result.txt" }),
    ).toBeNull();
    fireEvent.change(filter, { target: { value: "result" } });
    fireEvent.click(
      await screen.findByRole("button", {
        name: "library.importNamed: result.txt",
      }),
    );
    await waitFor(() =>
      expect(mocks.importArtifact).toHaveBeenCalledWith(
        "mine",
        "result.txt",
        null,
      ),
    );
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ view: "mine", parent_id: null }),
        expect.any(AbortSignal),
      ),
    );
    expect(await screen.findByText("preview")).toBeInTheDocument();
  });
});
