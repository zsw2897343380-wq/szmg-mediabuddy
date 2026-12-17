import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import MessageBubble from "./MessageBubble";
import type { ChatMessage } from "../hooks/useChat";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock("../../../hooks/useServerTimezone", () => ({
  useServerTimezone: () => "UTC",
}));

vi.mock("../../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => account,
}));

vi.mock("../../../context/VoiceOutputContext", () => ({
  useVoiceOutputContext: () => ({ speakingId: null, speak: vi.fn() }),
}));

vi.mock("../../../context/AgentContext", () => ({
  useAgent: () => ({
    activeAgent: current,
    agents: [{ agent_id: "a1", name: "Helper", icon_name: "bot" }],
  }),
}));

const upload = vi.hoisted(() => vi.fn());
vi.mock("../../../api/modules/library", () => ({ libraryApi: { upload } }));
vi.mock("../../../utils/antdMessage", () => ({
  message: { success: vi.fn() },
}));
const account = vi.hoisted(() => ({
  role: "admin",
  username: "ada",
  display_name: "Ada",
}));
const current = vi.hoisted(() => ({
  agent_id: "a1",
  name: "Helper",
  icon_name: "bot",
  kind: "project",
}));
function reply(content: string): ChatMessage {
  return {
    id: "m1",
    role: "assistant",
    content,
    status: "done",
    timestamp: Date.now(),
  };
}

describe("MessageBubble copy action on assistant replies", () => {
  it("saves only the visible project reply as Markdown in My files", async () => {
    upload.mockResolvedValue({ name: "Brief.md" });
    render(
      <MessageBubble
        message={reply("<think>private</think>Public brief")}
        agentId="a1"
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "library.importToLibrary" }),
    );
    fireEvent.change(await screen.findByLabelText("library.name"), {
      target: { value: "Brief.md" },
    });
    fireEvent.click(screen.getByRole("button", { name: "library.save" }));
    await waitFor(() =>
      expect(upload).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Brief.md",
          size: 12,
          type: "text/markdown",
        }),
        null,
      ),
    );
  });
  it("does not save partial project replies", () => {
    render(
      <MessageBubble
        message={{ ...reply("Partial"), status: "streaming" }}
        agentId="a1"
      />,
    );
    expect(
      screen.queryByRole("button", { name: "library.importToLibrary" }),
    ).toBeNull();
  });
  it("offers Copy on a reply that has nothing to read aloud", () => {
    render(
      <MessageBubble message={reply("```sh\nls -la\n```")} agentId="a1" />,
    );
    expect(screen.getByRole("button", { name: "common.copy" })).toBeTruthy();
    expect(screen.queryByTitle("voice.readAloud")).toBeNull();
  });

  it("offers Copy when read-aloud is turned off", () => {
    render(
      <MessageBubble
        message={reply("A plain answer.")}
        agentId="a1"
        readAloud={false}
      />,
    );
    expect(screen.getByRole("button", { name: "common.copy" })).toBeTruthy();
    expect(screen.queryByTitle("voice.readAloud")).toBeNull();
  });

  it("keeps Copy next to read-aloud on a normal reply", () => {
    render(<MessageBubble message={reply("A plain answer.")} agentId="a1" />);
    expect(screen.getByRole("button", { name: "common.copy" })).toBeTruthy();
    expect(screen.getByTitle("voice.readAloud")).toBeTruthy();
  });
});
