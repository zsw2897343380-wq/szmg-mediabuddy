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
  management: vi.fn(),
  builtins: vi.fn(),
  updateListing: vi.fn(),
  publishBuiltin: vi.fn(),
  publish: vi.fn(),
  refresh: vi.fn(),
  permissions: ["shared_experts_manage"],
}));
vi.mock("../../api/modules/publishedExperts", () => ({
  publishedExpertsApi: mocks,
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
  return { useTranslation: () => ({ t }) };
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
});
const show = () =>
  render(
    <MemoryRouter>
      <SharedExpertsPage />
    </MemoryRouter>,
  );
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
