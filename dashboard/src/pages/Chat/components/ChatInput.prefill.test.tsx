import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { createRef, StrictMode, useRef, useState } from "react";
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import type { ChatAttachment } from "../hooks/sseHelpers";

vi.mock("../../../hooks/useIsMobile", () => ({
  useIsMobile: () => false,
}));

vi.mock("../../../hooks/useSlashCommands", () => ({
  useSlashCommands: () => ({
    commands: [],
    labelFor: (cmd: string) => cmd,
  }),
}));

vi.mock("../../../hooks/useVoiceInput", () => ({
  useVoiceInput: () => ({
    recording: false,
    transcribing: false,
    realtime: false,
    start: vi.fn(),
    stop: vi.fn(),
    toggle: vi.fn(),
  }),
}));

vi.mock("../../../hooks/useKeepInVisualViewport", () => ({
  useKeepInVisualViewport: () => undefined,
}));

vi.mock("../../../hooks/viewport", () => ({
  isPwaDisplay: () => false,
  needsComposerVisualViewportFix: () => false,
}));

vi.mock("../../../hooks/useServerUploadLimit", () => ({
  useServerUploadLimit: () => ({ maxUploadBytes: 10485760, maxUploadMb: 10 }),
}));

vi.mock("../hooks/chatStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../hooks/chatStore")>()),
  onSteerRestore: () => () => undefined,
  readInputDraft: (agentId: string) =>
    agentId === "agent-2" ? "target expert draft" : "",
  writeInputDraft: vi.fn(),
}));

vi.mock("./ChatInputPreviewBar", () => ({
  default: ({ attachments }: { attachments: ChatAttachment[] }) => (
    <div>
      {attachments.map((attachment) => (
        <span key={attachment.url}>{attachment.filename}</span>
      ))}
    </div>
  ),
}));

vi.mock("../../../api/modules/octopAgents", () => ({
  octopAgentsApi: { markRead: vi.fn().mockResolvedValue(undefined) },
}));
vi.mock("../../../api/modules/octopThreads", () => ({
  octopThreadsApi: { rebind: vi.fn().mockResolvedValue({}) },
}));

vi.mock("./ChatInputActionsRow", () => ({
  default: ({
    onSubmit,
    canSend,
  }: {
    onSubmit: () => void;
    canSend: boolean;
  }) => (
    <button type="button" disabled={!canSend} onClick={onSubmit}>
      send
    </button>
  ),
}));

vi.mock("./ChatQueuedMessages", () => ({
  default: () => null,
}));

vi.mock("./SlashCommandMenu", () => ({
  default: () => null,
}));

vi.mock("./MentionPickerMenu", () => ({
  default: () => null,
  buildMentionItems: () => [],
}));

vi.mock("../hooks/useSlashMentionInput", () => ({
  useSlashMentionInput: ({
    text,
    setText,
    onSubmitRef,
  }: {
    text: string;
    setText: (v: string) => void;
    onSubmitRef: { current: () => void };
  }) => ({
    slashMenuOpen: false,
    slashMenuIndex: 0,
    setSlashMenuIndex: vi.fn(),
    mentionMenuOpen: false,
    mentionMenuIndex: 0,
    setMentionMenuIndex: vi.fn(),
    mentionQuery: "",
    mentionAgents: [],
    slashMenuFlat: [],
    slashMenuGroups: [],
    slashPickerGroups: [],
    slashMenuItems: [],
    mentionItems: [],
    filesLoading: false,
    filesError: null,
    runSlashCommand: vi.fn(),
    matchSlashCommand: () => null,
    handleMentionSelect: vi.fn(),
    handleSlashSelect: vi.fn(),
    handleTextChange: setText,
    handleKeyDown: (e: { key: string; preventDefault: () => void }) => {
      if (e.key === "Enter" && !e.preventDefault) return;
      void text;
      void onSubmitRef;
    },
  }),
}));

import ChatInput, { type ChatInputHandle } from "./ChatInput";
import { setPendingPrefillAttachments } from "../hooks/chatStore";
import { useChatNavigation } from "../hooks/useChatNavigation";

beforeEach(() => {
  vi.clearAllMocks();
  setPendingPrefillAttachments([]);
});

describe("ChatInput prefill clear-on-send", () => {
  it("does not restore stale initialText after send (skill-card prefill path)", async () => {
    // Mirrors welcome skill/quick-card flow:
    // 1) setPrefillText fills the composer imperatively while parent initialText
    //    is still ""
    // 2) parent keeps the prefill in a ref and re-passes it as initialText on
    //    the next render (e.g. after send updates chat state)
    // 3) composer must stay empty after send — not re-filled from that prop
    const onSend = vi.fn();
    const onCancel = vi.fn();
    const onNewChat = vi.fn();
    const inputRef = createRef<ChatInputHandle>();

    const { rerender } = render(
      <ChatInput
        ref={inputRef}
        onSend={onSend}
        onCancel={onCancel}
        onNewChat={onNewChat}
        isStreaming={false}
        initialText=""
        agentId="agent-1"
        threadId="thread-1"
      />,
    );

    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;
    const prefill = "请填写收件人：";

    act(() => {
      inputRef.current?.setPrefillText(prefill);
    });
    expect(textarea.value).toBe(prefill);

    fireEvent.click(screen.getByRole("button", { name: "send" }));
    expect(onSend).toHaveBeenCalledWith(prefill, undefined);
    expect(textarea.value).toBe("");

    // Parent re-render still holding the prefill string in initialText
    rerender(
      <ChatInput
        ref={inputRef}
        onSend={onSend}
        onCancel={onCancel}
        onNewChat={onNewChat}
        isStreaming={true}
        initialText={prefill}
        agentId="agent-1"
        threadId="thread-1"
      />,
    );

    expect(textarea.value).toBe("");
  });

  it("clears parent prefill via onComposerCleared so edited text cannot be overwritten", () => {
    const onSend = vi.fn();
    const onCancel = vi.fn();
    const onNewChat = vi.fn();
    const inputRef = createRef<ChatInputHandle>();
    let parentPrefill = "";

    const { rerender } = render(
      <ChatInput
        ref={inputRef}
        onSend={onSend}
        onCancel={onCancel}
        onNewChat={onNewChat}
        isStreaming={false}
        initialText=""
        onComposerCleared={() => {
          parentPrefill = "";
        }}
        agentId="agent-1"
        threadId="thread-1"
      />,
    );

    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;
    const prefill = "请填写收件人：";
    parentPrefill = prefill;

    act(() => {
      inputRef.current?.setPrefillText(prefill);
    });
    fireEvent.change(textarea, {
      target: { value: `${prefill}\n张三` },
    });

    fireEvent.click(screen.getByRole("button", { name: "send" }));
    expect(onSend).toHaveBeenCalledWith(`${prefill}\n张三`, undefined);
    expect(textarea.value).toBe("");
    expect(parentPrefill).toBe("");

    rerender(
      <ChatInput
        ref={inputRef}
        onSend={onSend}
        onCancel={onCancel}
        onNewChat={onNewChat}
        isStreaming={true}
        initialText={parentPrefill}
        onComposerCleared={() => {
          parentPrefill = "";
        }}
        agentId="agent-1"
        threadId="thread-1"
      />,
    );

    expect(textarea.value).toBe("");
  });

  it("keeps a reference prompt while the default agent finishes loading", () => {
    const ref = createRef<ChatInputHandle>();
    const props = {
      ref,
      onSend: vi.fn(),
      onCancel: vi.fn(),
      onNewChat: vi.fn(),
      isStreaming: false,
      threadId: null,
    };
    const { rerender } = render(
      <ChatInput {...props} agentId={null} disabled />,
    );
    const prompt = "请分析热点事件「南方十省强降雪」的传播趋势。";
    act(() => ref.current?.setPrefillText(prompt));
    rerender(<ChatInput {...props} initialText={prompt} agentId="agent-1" />);
    expect(screen.getByRole("textbox")).toHaveValue(prompt);
    fireEvent.click(screen.getByRole("button", { name: "send" }));
    expect(props.onSend).toHaveBeenCalledWith(prompt, undefined);
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("restores the target agent draft instead of carrying stale prefill", () => {
    const props = {
      onSend: vi.fn(),
      onCancel: vi.fn(),
      onNewChat: vi.fn(),
      isStreaming: false,
      initialText: "previous expert prompt",
      threadId: null,
    };
    const { rerender } = render(<ChatInput {...props} agentId="agent-1" />);

    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(textarea.value).toBe("previous expert prompt");

    rerender(<ChatInput {...props} agentId="agent-2" />);

    expect(textarea.value).toBe("target expert draft");
  });

  it("sends immediately in a team room while a turn is still streaming", () => {
    const onSend = vi.fn();
    const onQueue = vi.fn();
    render(
      <ChatInput
        onSend={onSend}
        onQueue={onQueue}
        onCancel={vi.fn()}
        onNewChat={vi.fn()}
        isStreaming
        isTeam
        agentId="team-1"
        threadId="thread-1"
      />,
    );
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "second question" } });
    fireEvent.click(screen.getByRole("button", { name: "send" }));
    expect(onSend).toHaveBeenCalledWith("second question", undefined);
    expect(onQueue).not.toHaveBeenCalled();
  });
});

describe("library attachment handoff", () => {
  const attachment: ChatAttachment = {
    url: "/api/attachment/library-notes.txt",
    filename: "library-notes.txt",
    workspacePath: "inbound/library-notes.txt",
    mediaType: "text/plain",
    kind: "file",
  };
  const inputProps = () => ({
    onSend: vi.fn(),
    onCancel: vi.fn(),
    onNewChat: vi.fn(),
    isStreaming: false,
  });

  it("restores attachments on the first mount and keeps them through StrictMode effect replay", () => {
    const props = inputProps();
    setPendingPrefillAttachments([attachment], "agent-1");
    render(
      <StrictMode>
        <ChatInput {...props} agentId="agent-1" />
      </StrictMode>,
    );
    expect(screen.getByText("library-notes.txt")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "send" })).toBeEnabled();
    expect(props.onSend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "send" }));
    expect(props.onSend).toHaveBeenCalledWith("", [attachment]);
    expect(screen.queryByText("library-notes.txt")).not.toBeInTheDocument();
  });

  it("waits for the target assistant and clears attachments when switching away", () => {
    const props = inputProps();
    setPendingPrefillAttachments([attachment], "agent-1");
    const { rerender } = render(<ChatInput {...props} agentId="agent-other" />);
    expect(screen.queryByText("library-notes.txt")).not.toBeInTheDocument();
    rerender(<ChatInput {...props} agentId="agent-1" />);
    expect(screen.getByText("library-notes.txt")).toBeInTheDocument();
    rerender(<ChatInput {...props} agentId="agent-other" />);
    expect(screen.queryByText("library-notes.txt")).not.toBeInTheDocument();
    rerender(<ChatInput {...props} agentId="agent-1" />);
    expect(screen.queryByText("library-notes.txt")).not.toBeInTheDocument();
  });

  it("keeps the attachment in a new chat after cross-route navigation and delayed session loading", () => {
    const props = inputProps();
    const loadHistory = vi.fn().mockResolvedValue(undefined);
    const clearMessages = vi.fn();
    const fetchSessions = vi.fn().mockResolvedValue([]);
    const refreshAgents = vi.fn().mockResolvedValue(undefined);
    const ensureThreadInList = vi.fn().mockResolvedValue("found");
    const sessions = [
      {
        id: "existing",
        name: "Existing chat",
        threadId: "existing",
        updatedAt: null,
        channelType: "dashboard",
        hasActivity: true,
      },
    ];
    function LibrarySource() {
      const navigate = useNavigate();
      return (
        <button
          onClick={() => {
            setPendingPrefillAttachments([attachment], "agent-1");
            navigate("/chat/agent-1", { state: { newChat: true } });
          }}
        >
          add library file
        </button>
      );
    }
    function ChatDestination() {
      const { agentId, threadId } = useParams();
      const location = useLocation();
      const prefillInputRef = useRef("");
      const [loaded, setLoaded] = useState(false);
      useChatNavigation({
        routeAgentId: agentId,
        threadId,
        resolvedAgentId: agentId,
        activeThreadId: threadId ?? null,
        sessions,
        sessionsLoading: !loaded,
        prefillInputRef,
        loadHistory,
        clearMessages,
        ensureThreadInList,
        fetchSessions,
        refreshAgents,
      });
      return (
        <>
          <output>{location.pathname}</output>
          <button onClick={() => setLoaded(true)}>load sessions</button>
          <ChatInput {...props} agentId={agentId} threadId={threadId} />
        </>
      );
    }
    render(
      <MemoryRouter initialEntries={["/library"]}>
        <Routes>
          <Route path="/library" element={<LibrarySource />} />
          <Route
            path="/chat/:agentId/:threadId?"
            element={<ChatDestination />}
          />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "add library file" }));
    expect(screen.getByText("library-notes.txt")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "load sessions" }));
    expect(screen.getByRole("status")).toHaveTextContent("/chat/agent-1");
    expect(screen.getByRole("status")).not.toHaveTextContent("existing");
    expect(screen.getByText("library-notes.txt")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "send" })).toBeEnabled();
    expect(loadHistory).not.toHaveBeenCalled();
    expect(props.onSend).not.toHaveBeenCalled();
  });
});
