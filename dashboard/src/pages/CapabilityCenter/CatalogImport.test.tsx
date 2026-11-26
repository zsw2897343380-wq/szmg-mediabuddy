import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CatalogImport from "./CatalogImport";

const mocks = vi.hoisted(() => ({
  importSkill: vi.fn(),
  createSkill: vi.fn(),
  imported: vi.fn(),
}));
vi.mock("../../api/modules/sharedSkills", () => ({ sharedSkillsApi: mocks }));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
vi.mock("../Agent/Skills/components/SkillImportModal", () => ({
  SkillImportModal: ({
    open,
    extraFields,
    onImportUrl,
    onImportZip,
  }: {
    open: boolean;
    extraFields: import("react").ReactNode;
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
        {extraFields}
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
  mocks.importSkill.mockResolvedValue({});
  mocks.createSkill.mockResolvedValue({});
});
async function selectTarget(selectPrimary = true) {
  render(
    <MemoryRouter>
      <CatalogImport
        open
        onClose={() => {}}
        onImported={mocks.imported}
        categories={[
          {
            category_id: "媒体技能",
            category_key: "媒体技能",
            parent_id: null,
            name: "媒体技能",
            sort_order: 0,
          },
          {
            category_id: "媒体技能:新闻写作",
            category_key: "新闻写作",
            parent_id: "媒体技能",
            name: "新闻写作",
            sort_order: 10,
          },
        ]}
      />
    </MemoryRouter>,
  );
  if (selectPrimary)
    fireEvent.change(
      screen.getByRole("combobox", { name: "sharedSkills.primaryCategory" }),
      { target: { value: "媒体技能" } },
    );
}
describe("database skill import", () => {
  it("requires a configured primary category before importing", async () => {
    await selectTarget(false);
    fireEvent.click(screen.getByRole("button", { name: "Test URL import" }));
    expect(mocks.importSkill).not.toHaveBeenCalled();
  });
  it("publishes a URL directly without selecting a package", async () => {
    await selectTarget();
    fireEvent.click(screen.getByRole("button", { name: "Test URL import" }));
    await waitFor(() =>
      expect(mocks.importSkill).toHaveBeenCalledWith({
        bundle_url: "https://example.com/skill.zip",
        overwrite: false,
        category: "",
        primary_category: "媒体技能",
        published: true,
      }),
    );
    expect(mocks.imported).toHaveBeenCalled();
  });
  it("preserves every ZIP file's base64 bytes when publishing a shared skill", async () => {
    await selectTarget();
    fireEvent.click(screen.getByRole("button", { name: "Test ZIP import" }));
    await waitFor(() =>
      expect(mocks.createSkill).toHaveBeenCalledWith({
        slug: "demo",
        files: [
          { path: "SKILL.md", content_base64: "IyBUZXN0" },
          { path: "image.bin", content_base64: "AP8=" },
        ],
        overwrite: false,
        category: "",
        primary_category: "媒体技能",
        published: true,
      }),
    );
  });
  it("publishes into a new secondary category", async () => {
    await selectTarget();
    fireEvent.change(
      screen.getByRole("combobox", { name: "capabilityCenter.skillCategory" }),
      {
        target: { value: "新闻写作" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "Test ZIP import" }));
    await waitFor(() =>
      expect(mocks.createSkill).toHaveBeenCalledWith(
        expect.objectContaining({ category: "新闻写作" }),
      ),
    );
  });
});
