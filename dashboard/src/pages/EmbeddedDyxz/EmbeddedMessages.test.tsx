import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import EmbeddedMessages from "./EmbeddedMessages";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { exists: () => false },
  }),
}));

it("submits a typed answer as respond with the pending request identity", () => {
  const decision = vi.fn();
  render(
    <EmbeddedMessages
      onDecision={decision}
      messages={[
        {
          id: "ask",
          role: "assistant",
          content: "",
          timestamp: 1,
          hitlData: {
            status: "pending",
            pending_id: "pause-1",
            action_requests: [
              {
                name: "ask_user_question",
                args: { questions: [{ question: "What topic?" }] },
              },
            ],
          },
        },
      ]}
    />,
  );
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "深圳新闻" },
  });
  fireEvent.click(screen.getByRole("button", { name: "chat.ask.review" }));
  fireEvent.click(screen.getByRole("button", { name: "chat.ask.submit" }));
  expect(decision).toHaveBeenCalledWith(
    [{ type: "respond", message: expect.stringContaining("深圳新闻") }],
    undefined,
    "pause-1",
  );
});

it("shows a running search and renders returned images with the shared tool UI", () => {
  const { rerender } = render(
    <EmbeddedMessages
      agentId="agent"
      onDecision={vi.fn()}
      messages={[
        {
          id: "search",
          role: "assistant",
          content: "",
          timestamp: 1,
          status: "streaming",
          toolData: { name: "image_search", displayName: "图片查询" },
        },
      ]}
    />,
  );
  expect(screen.getByRole("button", { name: /图片查询/ })).toHaveAttribute(
    "aria-busy",
    "true",
  );
  expect(screen.getByText("common.running")).toBeInTheDocument();
  rerender(
    <EmbeddedMessages
      agentId="agent"
      onDecision={vi.fn()}
      messages={[
        {
          id: "search",
          role: "assistant",
          content: "",
          timestamp: 1,
          status: "done",
          toolData: {
            name: "image_search",
            displayName: "图片查询",
            output: JSON.stringify([
              {
                type: "image",
                filename: "search.png",
                source: { type: "url", url: "https://example.com/search.png" },
              },
            ]),
          },
        },
      ]}
    />,
  );
  expect(screen.getByText("common.done")).toBeInTheDocument();
  expect(screen.getByAltText("search.png")).toHaveAttribute(
    "src",
    "https://example.com/search.png",
  );
});
