import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { savedDraft } from "../../../plugins/toolRenderers/parseToolOutput";
import MessageBubble from "./MessageBubble";
import type { ChatMessage } from "../hooks/useChat";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("react-router-dom", () => ({
  useParams: () => ({ agentId: "a1", threadId: "th1" }),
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
vi.mock("../../../api/modules/drafts", () => ({
  draftsApi: { save: upload, projects: async () => [] },
}));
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
  it("only recognizes a successful draft receipt", () => {
    const body = {
      kind: "library_draft",
      id: "f",
      project_id: null,
      name: "Brief.md",
    };
    expect(savedDraft({ status: 201, body })).toEqual(body);
    expect(savedDraft({ status: 409, body })).toBeNull();
    expect(savedDraft({ status: 201, body: {} })).toBeNull();
  });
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
          title: "Brief.md",
          content: "Public brief",
          format: "md",
          thread_id: "th1",
          message_id: "m1",
        }),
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
