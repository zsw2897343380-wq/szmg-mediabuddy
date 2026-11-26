import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import WelcomeScreen, {
  WelcomeComposerHeader,
  WelcomeSuggestions,
} from "./WelcomeScreen";
import { starterFixture } from "../../../hooks/chatStarters.fixture";
import {
  defaultCapsule,
  type ChatStarters,
} from "../../../hooks/useChatStarters";
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
afterEach(cleanup);
function starters(): ChatStarters {
  return {
    config: starterFixture,
    mode: starterFixture.modes[0],
    capsule: defaultCapsule(starterFixture.modes[0]),
    selectMode: vi.fn(),
    selectCapsule: vi.fn(),
    label: (zh: string) => zh,
    error: "",
    reload: vi.fn(),
  };
}
describe("published chat starters", () => {
  it("shows configured modes and switches without sending", () => {
    const data = starters();
    render(<WelcomeScreen starters={data} />);
    fireEvent.click(screen.getByRole("button", { name: /新闻采编/ }));
    expect(data.selectMode).toHaveBeenCalledWith("news");
  });
  it("uses the configured default capsule and permits clearing it", () => {
    const data = starters();
    render(<WelcomeComposerHeader starters={data} />);
    const button = screen.getByRole("button", { name: /APEC专题/ });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    expect(data.selectCapsule).toHaveBeenCalledWith("");
  });
  it("fills the full prompt rather than its title", () => {
    const onPromptClick = vi.fn();
    render(
      <WelcomeSuggestions
        starters={starters()}
        quickCards={[]}
        onPromptClick={onPromptClick}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /会议日报/ }));
    expect(onPromptClick).toHaveBeenCalledWith(
      starterFixture.modes[0].capsules[1].templates[0].prompt,
      { prefill: true },
    );
  });
  it("preserves expert suggestions when no capsule is selected", () => {
    const data = starters();
    data.capsule = undefined;
    const onPromptClick = vi.fn();
    render(
      <WelcomeSuggestions
        starters={data}
        quickCards={[
          {
            title: "核查稿件",
            description: "检查来源",
            prompt: "请核查这篇稿件",
            color: "#888",
            expertName: "记者",
          },
        ]}
        onPromptClick={onPromptClick}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /核查稿件/ }));
    expect(onPromptClick.mock.calls[0][0]).toContain("记者");
  });
});
