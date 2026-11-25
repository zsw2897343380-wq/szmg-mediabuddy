import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SkillHubTab from "./SkillHubTab";

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../../../../api/request", () => ({ request: mocks.request }));
vi.mock("./skillHubCache", () => ({
  loadRankingsCache: () => null,
  saveRankingsCache: vi.fn(),
}));
vi.mock("./SkillHubDetailDrawer", () => ({
  SkillHubDetailDrawer: ({
    open,
    skill,
  }: {
    open: boolean;
    skill: { name: string } | null;
  }) => (open ? <div role="dialog">{skill?.name}</div> : null),
}));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.request.mockImplementation(async (path: string) =>
    path.includes("rankings")
      ? {
          rankings: {
            recommended: {
              skills: [
                { slug: "one", name: "Installed skill", description: "First" },
                { slug: "two", name: "New skill", description: "Second" },
              ],
            },
          },
        }
      : [{ slug: "one" }],
  );
});
describe("skill discovery cards", () => {
  it("uses external discovery controls without duplicating the toolbar and refreshes on request", async () => {
    const props = {
      discovery: true,
      target: { type: "browse" as const },
      discoveryControls: {
        ranking: "recommended" as const,
        query: "",
        hideInstalled: false,
        refresh: 0,
      },
    };
    const { rerender } = render(<SkillHubTab {...props} />);
    await screen.findByRole("button", { name: "New skill" });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    rerender(
      <SkillHubTab
        {...props}
        discoveryControls={{ ...props.discoveryControls, refresh: 1 }}
      />,
    );
    await waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(2));
  });
  it("uses native details controls and hides installed results on request", async () => {
    render(<SkillHubTab discovery target={{ type: "agent", agentId: "a" }} />);
    await screen.findByRole("button", { name: "Installed skill" });
    await screen.findByLabelText("skills.installed");
    fireEvent.click(
      screen.getByRole("checkbox", { name: "capabilityCenter.hideInstalled" }),
    );
    expect(
      screen.queryByRole("button", { name: "Installed skill" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New skill" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("New skill");
    expect(
      mocks.request.mock.calls.some(([path]) =>
        String(path).includes("install"),
      ),
    ).toBe(false);
  });
  it("keeps refresh and search reachable when the market is unavailable", async () => {
    mocks.request.mockRejectedValue(new Error("Market offline"));
    render(<SkillHubTab discovery target={{ type: "browse" }} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Market offline",
    );
    expect(screen.getByRole("textbox")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "common.refresh" }));
    await waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(2));
  });
});
