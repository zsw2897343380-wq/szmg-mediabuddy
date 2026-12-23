import userEvent from "@testing-library/user-event";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import SharedExpertsPage from "./SharedExperts";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  request: vi.fn(),
  management: vi.fn(),
  editableFiles: vi.fn(),
  uploadAvatar: vi.fn(),
  builtins: vi.fn(),
  updateListing: vi.fn(),
  publishBuiltin: vi.fn(),
  publish: vi.fn(),
  refresh: vi.fn(),
  categories: vi.fn(),
  permissions: ["shared_experts_manage"],
}));
vi.mock("../../api/request", () => ({ request: mocks.request }));
vi.mock("../Experts/components/CreateFromExpertDrawer", () => ({
  default: ({
    shared,
    source,
  }: {
    shared: { fields: React.ReactNode };
    source: { expert: { id: string } };
  }) => (
    <div role="dialog" aria-label={source.expert.id}>
      {shared.fields}
    </div>
  ),
}));
vi.mock("../../api/modules/publishedExperts", () => ({
  publishedExpertsApi: mocks,
}));
vi.mock("../../components/AvatarPicker", () => ({
  ResourceAvatarPicker: ({ onPick }: { onPick: (file: File) => void }) => (
    <input
      type="file"
      aria-label="Icon file"
      onChange={(event) => onPick(event.target.files![0])}
    />
  ),
}));
vi.mock("../../api/modules/sharedCategories", () => ({
  sharedCategoriesApi: { list: mocks.categories },
}));
vi.mock("../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    id: 7,
    role: "user",
    permissions: mocks.permissions,
  }),
}));
vi.mock("../../context/AgentContext", () => ({
  useAgent: () => ({
    agents: [
      {
        agent_id: "mine",
        user_id: 7,
        name: "My private expert",
        description: "Mine",
      },
      {
        agent_id: "someone-else",
        user_id: 8,
        name: "Other user's expert",
        description: "Private",
      },
    ],
  }),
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
  return { useTranslation: () => ({ t, i18n: { language: "zh" } }) };
});
const listed = {
  id: "shared",
  name: "Shared expert",
  description: "A snapshot",
  primary_category: "media",
  category: "新闻",
  published: true,
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.permissions = ["shared_experts_manage"];
  mocks.management.mockResolvedValue([listed]);
  mocks.editableFiles.mockResolvedValue([
    { name: "SOUL.md", content: "Original" },
  ]);
  mocks.builtins.mockResolvedValue([
    {
      template_id: "general",
      name: "General",
      description: "General assistant",
      listing_id: null,
      primary_category: "media",
      category: "",
      published: false,
    },
  ]);
  mocks.updateListing.mockResolvedValue({});
  mocks.publishBuiltin.mockResolvedValue({});
  mocks.publish.mockResolvedValue({});
  mocks.categories.mockResolvedValue([
    {
      category_id: "media",
      category_key: "media",
      parent_id: null,
      name: "媒体专家",
    },
    {
      category_id: "Industry",
      category_key: "Industry",
      parent_id: null,
      name: "Industry",
    },
    {
      category_id: "Industry:Reporting",
      category_key: "Reporting",
      parent_id: "Industry",
      name: "Reporting",
    },
    {
      category_id: "media:新闻",
      category_key: "新闻",
      parent_id: "media",
      name: "新闻",
    },
  ]);
});
const show = () =>
  render(
    <MemoryRouter>
      <SharedExpertsPage />
    </MemoryRouter>,
  );
it("opens the personal creation drawer with the default template and shared categories", async () => {
  mocks.request.mockResolvedValue({ id: "default-template" });
  show();
  await screen.findByRole("button", { name: "common.edit" });
  fireEvent.click(screen.getByRole("button", { name: "sharedExperts.create" }));
  const drawer = await screen.findByRole("dialog", {
    name: "default-template",
  });
  expect(mocks.request).toHaveBeenCalledWith("/experts/default");
  expect(
    within(drawer).getByLabelText("sharedSkills.primaryCategory"),
  ).toBeInTheDocument();
  expect(within(drawer).getByRole("checkbox")).not.toBeChecked();
  expect(mocks.publish).not.toHaveBeenCalled();
});

it("creates a standalone draft from a ZIP without a personal expert", async () => {
  mocks.create.mockResolvedValue(listed);
  show();
  await screen.findByRole("button", { name: "common.edit" });
  fireEvent.click(
    screen.getByRole("button", { name: "sharedExperts.importZip" }),
  );
  const zip = new File(["data"], "Reporter.zip", { type: "application/zip" });
  await userEvent.upload(
    await screen.findByLabelText("sharedExperts.archive"),
    zip,
  );
  fireEvent.change(screen.getByLabelText("sharedSkills.primaryCategory"), {
    target: { value: "Industry" },
  });
  fireEvent.change(screen.getByLabelText("sharedExperts.category"), {
    target: { value: "Reporting" },
  });
  fireEvent.click(screen.getByRole("button", { name: "common.save" }));
  await waitFor(() =>
    expect(mocks.create).toHaveBeenCalledWith(
      {
        name: "Reporter",
        description: "",
        prompt: "",
        primary_category: "Industry",
        category: "Reporting",
        published: false,
      },
      zip,
    ),
  );
  expect(mocks.publish).not.toHaveBeenCalled();
});

it("updates metadata and prompt content without publishing a new expert", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: "common.edit" }));
  fireEvent.change(await screen.findByLabelText("sharedExperts.name"), {
    target: { value: "Updated expert" },
  });
  fireEvent.change(screen.getByLabelText("sharedExperts.promptContent"), {
    target: { value: "Updated prompt" },
  });
  fireEvent.click(screen.getByRole("button", { name: "common.save" }));
  await waitFor(() =>
    expect(mocks.updateListing).toHaveBeenCalledWith("shared", {
      primary_category: "media",
      category: "新闻",
      published: true,
      name: "Updated expert",
      description: "A snapshot",
      file_contents: [{ name: "SOUL.md", content: "Updated prompt" }],
    }),
  );
  expect(mocks.publish).not.toHaveBeenCalled();
});
it("requires its own permission and does not load private data without it", () => {
  mocks.permissions = ["shared_skills_manage"];
  show();
  expect(screen.getByText("common.noPermission")).toBeInTheDocument();
  expect(mocks.management).not.toHaveBeenCalled();
});
it("unlists without deleting the catalog entry", async () => {
  show();
  fireEvent.click(
    await screen.findByRole("button", { name: "sharedSkills.unpublish" }),
  );
  await waitFor(() =>
    expect(mocks.updateListing).toHaveBeenCalledWith("shared", {
      primary_category: "media",
      category: "新闻",
      published: false,
    }),
  );
});
it("publishes a built-in only after explicit category and status submission", async () => {
  show();
  await screen.findByText("Shared expert");
  fireEvent.click(screen.getByRole("tab", { name: "sharedExperts.builtin" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "sharedExperts.publish" }),
  );
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("sharedSkills.primaryCategory"), {
    target: { value: "Industry" },
  });
  fireEvent.change(dialog.getByLabelText("sharedExperts.category"), {
    target: { value: "Reporting" },
  });
  expect(mocks.publishBuiltin).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "common.save" }));
  await waitFor(() =>
    expect(mocks.publishBuiltin).toHaveBeenCalledWith("general", {
      primary_category: "Industry",
      category: "Reporting",
      published: true,
    }),
  );
});
it("offers only owned personal sources and supports saving an unpublished draft", async () => {
  show();
  await screen.findByText("Shared expert");
  fireEvent.click(screen.getByRole("tab", { name: "sharedExperts.mine" }));
  expect(screen.getByText("My private expert")).toBeInTheDocument();
  expect(screen.queryByText("Other user's expert")).toBeNull();
  expect(mocks.publish).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", { name: "sharedExperts.publish" }),
  );
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(
    dialog.getByRole("checkbox", { name: "sharedSkills.published" }),
  );
  fireEvent.change(dialog.getByLabelText("sharedSkills.primaryCategory"), {
    target: { value: "media" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "common.save" }));
  await waitFor(() =>
    expect(mocks.publish).toHaveBeenCalledWith("mine", {
      name: "My private expert",
      description: "Mine",
      primary_category: "media",
      category: "",
      published: false,
    }),
  );
});

it("keeps the expert editor open after an icon upload failure and supports retry", async () => {
  mocks.updateListing.mockResolvedValue(listed);
  mocks.uploadAvatar
    .mockRejectedValueOnce(new Error("Upload failed"))
    .mockResolvedValue(listed);
  render(
    <MemoryRouter>
      <SharedExpertsPage />
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "common.edit" }));
  const file = new File(["image"], "icon.png", { type: "image/png" });
  fireEvent.change(await screen.findByLabelText("Icon file"), {
    target: { files: [file] },
  });
  expect(mocks.uploadAvatar).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "common.save" }));
  await waitFor(() =>
    expect(mocks.uploadAvatar).toHaveBeenCalledWith("shared", file),
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "common.save" })).toBeEnabled(),
  );
  expect(screen.getByLabelText("Icon file")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "common.save" }));
  await waitFor(() => expect(mocks.uploadAvatar).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect(screen.queryByLabelText("Icon file")).not.toBeInTheDocument(),
  );
});

it("filters by category key while showing category names and combines with search", async () => {
  mocks.management.mockResolvedValue([
    listed,
    {
      ...listed,
      id: "two",
      name: "Other expert",
      primary_category: "Industry",
      category: "Reporting",
    },
  ]);
  show();
  await screen.findByText("Other expert");
  fireEvent.mouseDown(
    screen.getByRole("combobox", { name: "sharedCategories.all" }),
  );
  fireEvent.click(
    await screen.findByRole("menuitemcheckbox", { name: /媒体专家/ }),
  );
  expect(screen.queryByText("Other expert")).not.toBeInTheDocument();
  expect(screen.getByText("Shared expert")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("sharedExperts.search"), {
    target: { value: "Other" },
  });
  expect(screen.queryByText("Other expert")).not.toBeInTheDocument();
  expect(screen.queryByText("Shared expert")).not.toBeInTheDocument();
  fireEvent.mouseDown(
    screen
      .getByRole("combobox", { name: "sharedCategories.all" })
      .closest(".ant-select")!
      .querySelector(".ant-select-clear")!,
  );
  expect(screen.getByText("Other expert")).toBeInTheDocument();
  expect(screen.queryByText("Shared expert")).not.toBeInTheDocument();
});
