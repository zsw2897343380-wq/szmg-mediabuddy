import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chatStartersApi } from "../../api/modules/chatStarters";
import { starterFixture } from "../../hooks/chatStarters.fixture";
import ChatStartersPage from "./ChatStarters";

const translate = vi.hoisted(() => (key: string) => key);
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: translate }),
}));
vi.mock("../../hooks/useCurrentUser", () => ({ useCurrentUser: () => ({}) }));
vi.mock("../../utils/permissions", () => ({ userCan: () => true }));
vi.mock("../../layouts/PageShell", () => ({
  default: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("../../api/modules/capsuleLists", () => ({
  listsApi: { all: async () => [] },
}));
vi.mock("../../api/modules/chatStarters", () => ({
  chatStartersApi: { management: vi.fn(), resources: vi.fn(), save: vi.fn() },
}));

beforeEach(() => {
  vi.mocked(chatStartersApi.management).mockResolvedValue({
    revision: 0,
    published_at: null,
    draft: structuredClone(starterFixture),
    published: structuredClone(starterFixture),
  });
  vi.mocked(chatStartersApi.resources).mockResolvedValue({
    users: [{ username: "alice", display_name: "Alice" }],
    experts: [],
    skills: [],
  });
  vi.mocked(chatStartersApi.save).mockClear();
  vi.mocked(chatStartersApi.save).mockImplementation(async (config) => ({
    revision: 1,
    published_at: null,
    draft: config,
    published: structuredClone(starterFixture),
  }));
});

describe("capsule page links", () => {
  it("restores templates when clearing a URL and preserves chat config when saving a link", async () => {
    render(<ChatStartersPage />);
    fireEvent.click(
      (await screen.findAllByRole("button", { name: "common.edit" }))[0],
    );
    const dialog = within(screen.getByRole("dialog"));
    const title = starterFixture.modes[0].capsules[0].templates[0].title;
    expect(dialog.getByDisplayValue(title)).toBeInTheDocument();
    const employees = dialog.getByRole("switch", {
      name: "chatStarters.groupVisible",
    });
    expect(employees).not.toBeChecked();
    fireEvent.click(employees);
    fireEvent.mouseDown(dialog.getByLabelText("chatStarters.h5Allowlist"));
    fireEvent.click(await screen.findByText("Alice (@alice)"));
    const url = dialog.getByLabelText("chatStarters.h5Url");
    fireEvent.change(url, { target: { value: "https://example.com/h5" } });
    expect(dialog.queryByDisplayValue(title)).not.toBeInTheDocument();
    expect(
      dialog.getByRole("link", { name: "chatStarters.testOpen" }),
    ).toHaveAttribute("href", "https://example.com/h5");
    fireEvent.change(url, { target: { value: "" } });
    expect(dialog.getByDisplayValue(title)).toBeInTheDocument();
    fireEvent.change(url, { target: { value: "https://example.com/h5" } });
    fireEvent.click(dialog.getByRole("button", { name: "common.save" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "chatStarters.saveDraft" }),
    );
    await waitFor(() => expect(chatStartersApi.save).toHaveBeenCalled());
    const capsule = vi.mocked(chatStartersApi.save).mock.calls[0][0].modes[0]
      .capsules[0];
    expect(capsule.h5_group_visible).toBe(true);
    expect(capsule.h5_allowlist).toEqual(["alice"]);
    expect(
      vi.mocked(chatStartersApi.save).mock.calls[0][0].modes[0].capsules[1]
        .h5_allowlist ?? [],
    ).toEqual([]);
    expect(capsule.h5_url).toBe("https://example.com/h5");
    expect(capsule.templates).toEqual(
      starterFixture.modes[0].capsules[0].templates,
    );
    expect(
      vi.mocked(chatStartersApi.save).mock.calls[0][0].modes[0]
        .default_capsule_id,
    ).not.toBe(capsule.id);
  }, 30_000);
});

describe("H5 allowlist copy", () => {
  it.each([true, false])(
    "copies across modes without changing the source (merge=%s)",
    async (merge) => {
      const draft = structuredClone(starterFixture);
      draft.modes[0].capsules[0].h5_allowlist = ["alice", "bob"];
      draft.modes[1].capsules[0].h5_allowlist = ["bob", "chen"];
      draft.modes[1].capsules[0].h5_list_ids = ["news"];
      vi.mocked(chatStartersApi.management).mockResolvedValueOnce({
        revision: 0,
        published_at: null,
        draft,
        published: starterFixture,
      });
      render(<ChatStartersPage />);
      fireEvent.click(
        (await screen.findAllByRole("button", { name: "common.edit" }))[0],
      );
      const dialog = within(screen.getByRole("dialog"));
      const picker = dialog.getByRole("combobox", {
        name: "chatStarters.copyFrom",
      });
      fireEvent.mouseDown(picker);
      expect(screen.queryByText("媒体助理 / 深圳动态 (2)")).toBeNull();
      fireEvent.click(await screen.findByText("新闻采编 / 稿件写作 (3)"));
      if (merge) fireEvent.click(dialog.getByText("chatStarters.mergeList"));
      else {
        fireEvent.click(dialog.getByText("chatStarters.replaceList"));
        await screen.findByText("chatStarters.replaceConfirm");
        fireEvent.click(
          screen
            .getAllByRole("button", { name: "chatStarters.replaceList" })
            .find((btn) => !screen.getByRole("dialog").contains(btn))!,
        );
      }
      await waitFor(() =>
        expect(
          dialog.getByRole("button", { name: "chatStarters.mergeList" }),
        ).toBeDisabled(),
      );
      fireEvent.click(dialog.getByRole("button", { name: "common.save" }));
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "chatStarters.saveDraft" }),
      );
      await waitFor(() => expect(chatStartersApi.save).toHaveBeenCalled());
      const modes = vi.mocked(chatStartersApi.save).mock.calls[0][0].modes;
      expect(modes[0].capsules[0].h5_list_ids).toEqual(["news"]);
      expect(modes[0].capsules[0].h5_allowlist).toEqual(
        merge ? ["alice", "bob", "chen"] : ["bob", "chen"],
      );
      expect(modes[1].capsules[0].h5_allowlist).toEqual(["bob", "chen"]);
    },
    30000,
  );
});
