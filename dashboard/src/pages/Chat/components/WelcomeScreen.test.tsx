import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import WelcomeScreen, {
  WelcomeComposerHeader,
  WelcomeSuggestions,
} from "./WelcomeScreen";
import { starterFixture } from "../../../hooks/chatStarters.fixture";
import type { ChatStarters } from "../../../hooks/useChatStarters";
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
afterEach(cleanup);
function starters(): ChatStarters {
  return {
    config: starterFixture,
    mode: starterFixture.modes[0],
    displayMode: starterFixture.modes[0],
    capsule: starterFixture.modes[0].capsules[1],
    capsuleId: "apec",
    selectMode: vi.fn(),
    selectCapsule: vi.fn(),
    reset: vi.fn(),
    label: (zh: string) => zh,
    error: "",
    reload: vi.fn(),
  };
}
describe("published chat starters", () => {
  it.each(["", "/", "/index.html"])(
    "marks PC media links and keeps the same tab (%s)",
    (suffix) => {
      const data = starters();
      data.displayMode = structuredClone(data.displayMode!);
      data.displayMode.capsules[0].h5_url =
        "/extensions/media-buddy" + suffix + "?chat=embedded#/news";
      render(<WelcomeComposerHeader starters={data} />);
      const link = screen.getByRole("link", {
        name: new RegExp(data.displayMode.capsules[0].name),
      });
      expect(link).toHaveAttribute(
        "href",
        window.location.origin +
          "/extensions/media-buddy/?chat=dashboard#/news",
      );
      expect(link).toHaveAttribute("target", "_self");
    },
  );
  it("opens link capsules in a new tab without changing the chat selection", () => {
    const data = starters();
    data.displayMode = structuredClone(data.displayMode!);
    data.displayMode.capsules[0].h5_url = "https://example.com/h5";
    render(<WelcomeComposerHeader starters={data} />);
    const link = screen.getByRole("link", {
      name: new RegExp(data.displayMode.capsules[0].name),
    });
    expect(link).toHaveAttribute("href", "https://example.com/h5");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).not.toHaveAttribute("aria-pressed");
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
    expect(data.selectCapsule).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /APEC专题/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
  it("shows configured modes and switches without sending", () => {
    const data = starters();
    render(<WelcomeScreen starters={data} />);
    fireEvent.click(screen.getByRole("button", { name: /新闻采编/ }));
    expect(data.selectMode).toHaveBeenCalledWith("news");
  });
  it("shows an explicitly selected capsule and permits clearing it", () => {
    const data = starters();
    render(<WelcomeComposerHeader starters={data} />);
    const button = screen.getByRole("button", { name: /APEC专题/ });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    expect(data.selectCapsule).toHaveBeenCalledWith("");
  });
  it("shows the first mode as selected while leaving its capsules unpressed", () => {
    const data = starters();
    data.capsule = undefined;
    data.capsuleId = undefined;
    render(
      <>
        <WelcomeScreen starters={data} />
        <WelcomeComposerHeader starters={data} />
      </>,
    );
    expect(screen.getByRole("button", { name: /媒体助理/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: /APEC专题/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    fireEvent.click(screen.getByRole("button", { name: /APEC专题/ }));
    expect(data.selectCapsule).toHaveBeenCalledWith("apec");
  });
  it("hides the capsule strip when no modes are published", () => {
    const data = starters();
    data.displayMode = undefined;
    const { container } = render(<WelcomeComposerHeader starters={data} />);
    expect(container).toBeEmptyDOMElement();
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
