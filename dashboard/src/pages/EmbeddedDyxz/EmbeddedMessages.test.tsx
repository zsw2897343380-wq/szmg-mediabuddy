import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import EmbeddedMessages from "./EmbeddedMessages";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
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
