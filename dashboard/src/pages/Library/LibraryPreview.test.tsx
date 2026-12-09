import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { LibraryItem } from "../../api/modules/library";
const mocks = vi.hoisted(() => ({ file: vi.fn(), t: (key: string) => key }));
vi.mock("../../api/modules/library", () => ({
  libraryApi: { file: mocks.file },
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: mocks.t }) }));
vi.mock("../../components/DocumentPreviewCore", () => ({
  default: () => <div>document preview</div>,
}));
import LibraryPreview from "./LibraryPreview";
const item: LibraryItem = {
  id: "x",
  name: "unsafe.html",
  parent_id: null,
  kind: "file",
  mime_type: "text/html",
  size_bytes: 30,
  favorite: false,
  created_at: 1,
  updated_at: 1,
  owner_name: "Alice",
  parent_name: "",
  accessed_at: null,
  is_space: false,
  can_edit: true,
  can_manage: true,
  can_delete: true,
};

describe("library preview", () => {
  it("renders HTML file content as text without mounting executable markup", async () => {
    const source = '<img src="x" onerror="alert(1)"><script>alert(1)</script>';
    mocks.file.mockResolvedValue({ text: async () => source });
    const { container } = render(
      <LibraryPreview item={item} onDownload={vi.fn()} />,
    );
    expect(await screen.findByText(source)).toBeInTheDocument();
    expect(container.querySelector("script, img")).toBeNull();
  });

  it("offers a download for large text files without fetching them", () => {
    mocks.file.mockClear();
    render(
      <LibraryPreview
        item={{ ...item, size_bytes: 3 * 1024 * 1024 }}
        onDownload={vi.fn()}
      />,
    );
    expect(screen.getByText("library.downloadToPreview")).toBeInTheDocument();
    expect(mocks.file).not.toHaveBeenCalled();
  });
});
