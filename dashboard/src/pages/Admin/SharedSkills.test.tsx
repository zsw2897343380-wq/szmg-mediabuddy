import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import SharedSkillsPage from "./SharedSkills";

const mocks = vi.hoisted(() => ({
  management: vi.fn(),
  managementDetail: vi.fn(),
  uploadArchive: vi.fn(),
  uploadAvatar: vi.fn(),
  builtins: vi.fn(),
  updateListing: vi.fn(),
  publishBuiltin: vi.fn(),
  categories: vi.fn(),
  permissions: ["shared_skills_manage"],
}));
vi.mock("../../api/modules/sharedSkills", () => ({ sharedSkillsApi: mocks }));
vi.mock("../../components/AvatarPicker", () => ({
  ResourceAvatarPicker: ({ onPick }: { onPick: (file: File) => void }) => (
    <input
      type="file"
      aria-label="Icon file"
      onChange={(event) => onPick(event.target.files![0])}
    />
  ),
}));
vi.mock("../../api/modules/skillArchives", () => ({
  uploadSkillArchive: mocks.uploadArchive,
}));
vi.mock("../../api/modules/sharedCategories", () => ({
  sharedCategoriesApi: { list: mocks.categories },
}));
vi.mock("../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ role: "user", permissions: mocks.permissions }),
}));
vi.mock("../../layouts/PageShell", () => ({
  default: ({
    children,
    actions,
  }: {
    children: import("react").ReactNode;
    actions: import("react").ReactNode;
  }) => (
    <>
      {actions}
      {children}
    </>
  ),
}));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
vi.mock("../CapabilityCenter/CatalogImport", () => ({ default: () => null }));
const shared = {
  slug: "news",
  name: "News",
  description: "Write",
  primary_category: "推荐工具",
  category: "写作",
  source: "upload",
  published: true,
  archive_backed: false,
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.permissions = ["shared_skills_manage"];
  mocks.management.mockResolvedValue([shared]);
  mocks.managementDetail.mockResolvedValue({ ...shared, raw: "# Original" });
  mocks.builtins.mockResolvedValue([
    {
      ...shared,
      slug: "system",
      name: "System",
      primary_category: "媒体技能",
      category: "",
      source: "builtin",
      published: false,
      conflict: false,
    },
  ]);
  mocks.updateListing.mockResolvedValue({});
  mocks.uploadArchive.mockResolvedValue({});
  mocks.uploadAvatar.mockResolvedValue({
    ...shared,
    icon_url: "/api/shared-skills/news/avatar?v=new",
  });
  mocks.publishBuiltin.mockResolvedValue({});
  mocks.categories.mockResolvedValue([
    {
      category_id: "媒体技能",
      category_key: "媒体技能",
      parent_id: null,
      name: "媒体技能",
    },
    {
      category_id: "推荐工具",
      category_key: "推荐工具",
      parent_id: null,
      name: "推荐工具",
    },
    {
      category_id: "媒体工具",
      category_key: "媒体工具",
      parent_id: null,
      name: "媒体工具",
    },
    {
      category_id: "推荐工具:写作",
      category_key: "写作",
      parent_id: "推荐工具",
      name: "写作",
    },
    {
      category_id: "媒体工具:图片",
      category_key: "图片",
      parent_id: "媒体工具",
      name: "图片",
    },
  ]);
});
it("does not load or expose management for an ordinary user", () => {
  mocks.permissions = ["skill_packages"];
  render(<SharedSkillsPage />);
  expect(screen.getByText("common.noPermission")).toBeInTheDocument();
  expect(mocks.management).not.toHaveBeenCalled();
  expect(
    screen.queryByRole("button", { name: "sharedSkills.import" }),
  ).toBeNull();
});
it("unpublishes a shared skill and refreshes its listing", async () => {
  render(<SharedSkillsPage />);
  fireEvent.click(
    await screen.findByRole("button", { name: "sharedSkills.unpublish" }),
  );
  await waitFor(() =>
    expect(mocks.updateListing).toHaveBeenCalledWith("news", {
      primary_category: "推荐工具",
      category: "写作",
      published: false,
    }),
  );
  await waitFor(() => expect(mocks.management).toHaveBeenCalledTimes(2));
});
it("publishes a built-in into a new primary and secondary category", async () => {
  render(<SharedSkillsPage />);
  await screen.findByText("News");
  fireEvent.click(
    screen.getByRole("tab", { name: "capabilityCenter.systemSkills" }),
  );
  fireEvent.click(
    await screen.findByRole("button", {
      name: "sharedSkills.configurePublish",
    }),
  );
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(
    dialog.getByRole("combobox", { name: "sharedSkills.primaryCategory" }),
    { target: { value: "媒体工具" } },
  );
  fireEvent.change(
    dialog.getByRole("combobox", { name: "capabilityCenter.skillCategory" }),
    { target: { value: "图片" } },
  );
  fireEvent.click(dialog.getByRole("button", { name: "sharedSkills.publish" }));
  await waitFor(() =>
    expect(mocks.publishBuiltin).toHaveBeenCalledWith("system", {
      primary_category: "媒体工具",
      category: "图片",
      published: true,
    }),
  );
});
it("keeps the dialog and displays a failed save", async () => {
  mocks.updateListing.mockRejectedValueOnce(new Error("Save rejected"));
  render(<SharedSkillsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "common.edit" }));
  fireEvent.click(await screen.findByRole("button", { name: "common.save" }));
  expect(await screen.findByText("Save rejected")).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("saves edited skill content under the existing slug", async () => {
  render(<SharedSkillsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "common.edit" }));
  fireEvent.change(await screen.findByLabelText("sharedSkills.content"), {
    target: { value: "# Updated" },
  });
  fireEvent.click(screen.getByRole("button", { name: "common.save" }));
  await waitFor(() =>
    expect(mocks.updateListing).toHaveBeenCalledWith("news", {
      primary_category: "推荐工具",
      category: "写作",
      published: true,
      raw: "# Updated",
    }),
  );
});

it("replaces files under the selected slug even when the ZIP folder has a new name", async () => {
  const file = new File(["zip"], "update.zip");
  render(<SharedSkillsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "common.edit" }));
  fireEvent.change(await screen.findByLabelText("sharedSkills.replaceZip"), {
    target: { files: [file] },
  });
  await screen.findByText("sharedSkills.replacementReady");
  fireEvent.click(screen.getByRole("button", { name: "common.save" }));
  await waitFor(() =>
    expect(mocks.uploadArchive).toHaveBeenCalledWith(
      "/shared-skills/management/skills/news/archive",
      file,
      {
        primary_category: "推荐工具",
        category: "写作",
        published: true,
      },
    ),
  );
});

it("keeps the ZIP replacement when the server rejects its contents", async () => {
  mocks.uploadArchive.mockRejectedValueOnce(new Error("Single skill required"));
  render(<SharedSkillsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "common.edit" }));
  fireEvent.change(await screen.findByLabelText("sharedSkills.replaceZip"), {
    target: { files: [new File(["zip"], "many.zip")] },
  });
  fireEvent.click(screen.getByRole("button", { name: "common.save" }));
  await screen.findByText("Single skill required");
  expect(mocks.updateListing).not.toHaveBeenCalled();
  expect(screen.getByText("many.zip")).toBeInTheDocument();
});

it("previews an archived manifest read-only and saves only listing metadata", async () => {
  mocks.managementDetail.mockResolvedValue({
    ...shared,
    archive_backed: true,
    raw: "# Original",
  });
  render(<SharedSkillsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "common.edit" }));
  expect(await screen.findByLabelText("sharedSkills.content")).toHaveAttribute(
    "readonly",
  );
  fireEvent.click(screen.getByRole("button", { name: "common.save" }));
  await waitFor(() =>
    expect(mocks.updateListing).toHaveBeenCalledWith("news", {
      primary_category: "推荐工具",
      category: "写作",
      published: true,
    }),
  );
});

it("uploads the selected skill icon only when saving", async () => {
  render(<SharedSkillsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "common.edit" }));
  const file = new File(["image"], "icon.png", { type: "image/png" });
  fireEvent.change(await screen.findByLabelText("Icon file"), {
    target: { files: [file] },
  });
  expect(mocks.uploadAvatar).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "common.save" }));
  await waitFor(() =>
    expect(mocks.uploadAvatar).toHaveBeenCalledWith("news", file),
  );
  await waitFor(() =>
    expect(screen.getByLabelText("Icon file")).not.toBeVisible(),
  );
});

it("narrows skills to a secondary category and resets on tab change", async () => {
  mocks.management.mockResolvedValue([
    shared,
    { ...shared, slug: "draft", name: "Draft", category: "" },
  ]);
  render(<SharedSkillsPage />);
  await screen.findByText("Draft");
  fireEvent.mouseDown(
    screen.getByRole("combobox", { name: "sharedCategories.all" }),
  );
  fireEvent.click(
    await screen.findByRole("menuitemcheckbox", { name: /推荐工具/ }),
  );
  expect(screen.getByText("Draft")).toBeInTheDocument();
  fireEvent.click(
    await screen.findByRole("menuitemcheckbox", { name: /写作/ }),
  );
  expect(screen.queryByText("Draft")).not.toBeInTheDocument();
  expect(screen.getByText("News")).toBeInTheDocument();
  fireEvent.mouseDown(
    screen.getByRole("combobox", { name: "sharedCategories.all" }),
  );
  const submenu = (
    await screen.findByRole("menuitemcheckbox", { name: /写作/ })
  ).closest("ul")!;
  fireEvent.click(within(submenu).getByText("capabilityCenter.uncategorized"));
  expect(screen.getByText("Draft")).toBeInTheDocument();
  expect(screen.queryByText("News")).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("tab", { name: "capabilityCenter.systemSkills" }),
  );
  expect(await screen.findByText("System")).toBeInTheDocument();
});
