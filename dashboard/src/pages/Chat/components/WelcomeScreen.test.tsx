import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import WelcomeScreen, { WelcomeSuggestions } from "./WelcomeScreen";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
afterEach(cleanup);

describe("MediaBuddy welcome layout", () => {
  it("switches between media scenes without submitting a message", () => {
    const onSceneChange = vi.fn();
    render(<WelcomeScreen scene="office" onSceneChange={onSceneChange} />);
    expect(
      screen
        .getByRole("button", { name: "chatWelcome.scenes.office" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(
      screen.getByRole("button", { name: "chatWelcome.scenes.code" }),
    );
    expect(onSceneChange).toHaveBeenCalledWith("code");
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("prefills a suggestion and preserves expert attribution", () => {
    const onPromptClick = vi.fn();
    render(
      <WelcomeSuggestions
        quickCards={[
          {
            title: "核查稿件",
            description: "检查来源",
            prompt: "请核查这篇稿件",
            color: "#888888",
            expertName: "记者",
          },
        ]}
        onPromptClick={onPromptClick}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /核查稿件/ }));
    expect(onPromptClick).toHaveBeenCalledWith(
      expect.stringContaining("请核查这篇稿件"),
      { prefill: true },
    );
    expect(onPromptClick.mock.calls[0][0]).toContain("记者");
  });

  it("shows category-specific media suggestions", () => {
    render(
      <WelcomeSuggestions
        quickCards={[]}
        selectedCategory="factChecking"
        onPromptClick={vi.fn()}
      />,
    );
    expect(screen.getAllByRole("button")).toHaveLength(4);
    expect(
      screen.getByRole("button", {
        name: /chatWelcome.taskSuggestions.factChecking.1/,
      }),
    ).toBeTruthy();
  });
});
