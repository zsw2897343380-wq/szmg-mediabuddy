import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CatalogImport from "./CatalogImport";

const mocks = vi.hoisted(() => ({
  listWritable: vi.fn(),
  importSkill: vi.fn(),
  createSkill: vi.fn(),
  imported: vi.fn(),
}));
vi.mock("../../api/modules/skillPackages", () => ({ skillPackagesApi: mocks }));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
vi.mock("../Agent/Skills/components/SkillImportModal", () => ({
  SkillImportModal: ({
    open,
    onImportUrl,
    onImportZip,
  }: {
    open: boolean;
    onImportUrl: (
      url: string,
      options: { overwrite: boolean },
    ) => Promise<unknown>;
    onImportZip: (
      skills: {
        slug: string;
        files: { path: string; contentBase64: string }[];
      }[],
      options: { overwrite: boolean },
    ) => Promise<unknown>;
  }) =>
    open ? (
      <>
        <button
          onClick={() =>
            void onImportUrl("https://example.com/skill.zip", {
              overwrite: false,
            })
          }
        >
          Test URL import
        </button>
        <button
          onClick={() =>
            void onImportZip(
              [
                {
                  slug: "demo",
                  files: [
                    { path: "SKILL.md", contentBase64: "IyBUZXN0" },
                    { path: "image.bin", contentBase64: "AP8=" },
                  ],
                },
              ],
              { overwrite: false },
            )
          }
        >
          Test ZIP import
        </button>
      </>
    ) : null,
}));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.listWritable.mockResolvedValue([
    {
      id: "p1",
      name: "Writable package",
      shared: true,
      visibility: "all",
      copy_policy: "snapshot",
    },
  ]);
  mocks.importSkill.mockResolvedValue({});
  mocks.createSkill.mockResolvedValue({});
});
async function selectTarget() {
  render(
    <MemoryRouter>
      <CatalogImport open onClose={() => {}} onImported={mocks.imported} />
    </MemoryRouter>,
  );
  await waitFor(() => expect(mocks.listWritable).toHaveBeenCalled());
  fireEvent.mouseDown(screen.getByRole("combobox"));
  fireEvent.click(await screen.findByText("Writable package"));
  fireEvent.click(
    screen.getByRole("button", { name: "capabilityCenter.nextStep" }),
  );
}
describe("database skill import", () => {
  it("requires a writable package before submitting a URL", async () => {
    await selectTarget();
    fireEvent.click(screen.getByRole("button", { name: "Test URL import" }));
    await waitFor(() =>
      expect(mocks.importSkill).toHaveBeenCalledWith("p1", {
        bundle_url: "https://example.com/skill.zip",
        overwrite: false,
      }),
    );
    expect(mocks.imported).toHaveBeenCalled();
  });
  it("preserves every ZIP file's base64 bytes when writing to the package", async () => {
    await selectTarget();
    fireEvent.click(screen.getByRole("button", { name: "Test ZIP import" }));
    await waitFor(() =>
      expect(mocks.createSkill).toHaveBeenCalledWith("p1", {
        name: "demo",
        files: [
          { path: "SKILL.md", content_base64: "IyBUZXN0" },
          { path: "image.bin", content_base64: "AP8=" },
        ],
        overwrite: false,
      }),
    );
  });
  it("does not allow continuing when there are no writable packages", async () => {
    mocks.listWritable.mockResolvedValue([
      { id: "private", name: "Private", shared: false },
      { id: "group", name: "Group", shared: true, visibility: "groups" },
      {
        id: "denied",
        name: "Denied",
        shared: true,
        visibility: "all",
        copy_policy: "deny",
      },
    ]);
    render(
      <MemoryRouter>
        <CatalogImport open onClose={() => {}} onImported={mocks.imported} />
      </MemoryRouter>,
    );
    await waitFor(() => expect(mocks.listWritable).toHaveBeenCalled());
    expect(
      screen.getByRole("button", { name: "capabilityCenter.nextStep" }),
    ).toBeDisabled();
    expect(mocks.createSkill).not.toHaveBeenCalled();
  });
});
