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
