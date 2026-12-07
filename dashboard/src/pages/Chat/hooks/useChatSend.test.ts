import { act, renderHook, waitFor } from "@testing-library/react";
import type { TFunction } from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useChatSend } from "./useChatSend";
import type { Session } from "./useSessions";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  send: vi.fn(),
  sendTurn: vi.fn(),
}));
vi.mock("react-router-dom", () => ({ useNavigate: () => mocks.navigate }));
vi.mock("./chatStore", () => ({
  appendUserMessage: vi.fn(),
  getSnapshot: () => ({ messages: [] }),
  detachSessionKey: vi.fn(),
  setMessages: vi.fn(),
  clearMessages: vi.fn(),
  renameSessionKey: vi.fn(),
  sendTurn: mocks.sendTurn,
}));
vi.mock("../localExecution", () => ({
  localDirectoryMissing: () => false,
  pinLocalExecution: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

function setup(overrides: Partial<Parameters<typeof useChatSend>[0]> = {}) {
  return renderHook(() =>
    useChatSend({
      resolvedAgentId: "agent",
      activeThreadId: "thread",
      selectedModel: null,
      selectedConnectors: [],
      selectedKnowledgeBaseIds: [],
      reasoningMode: "auto",
      reasoningEffort: null,
      sendMessage: mocks.send,
      createSession: () => ({
        session: {} as Session,
        resolvedId: Promise.resolve("created"),
      }),
      t: ((key: string) => key) as TFunction,
      ...overrides,
    }),
  );
}

describe("chat capsule transport", () => {
  it.each([undefined, "", "apec"])(
    "preserves capsule selection %s in an existing thread",
    (capsuleId) => {
      const { result } = setup({ capsuleId });
      act(() => {
        result.current.handleSend("question");
      });
      expect(mocks.send).toHaveBeenCalledOnce();
      expect(mocks.send.mock.calls[0][15]).toBe(capsuleId);
    },
  );

  it("does not apply the active thread's scene exit to a background queued thread", () => {
    const { result } = setup({ capsuleId: "" });
    act(() => {
      result.current.handleSend("queued question", undefined, {
        threadId: "other-thread",
      });
    });
    expect(mocks.send.mock.calls[0][4]).toBe("other-thread");
    expect(mocks.send.mock.calls[0][15]).toBeUndefined();
  });

  it.each(["", "apec"])(
    "sends the explicit initial capsule %s after creating a thread",
    async (capsuleId) => {
      const { result } = setup({ activeThreadId: null, capsuleId });
      act(() => {
        result.current.handleSend("first question");
      });
      await waitFor(() => expect(mocks.sendTurn).toHaveBeenCalledOnce());
      expect(mocks.sendTurn.mock.calls[0][0]).toBe("created");
      expect(mocks.sendTurn.mock.calls[0][17]).toBe(capsuleId);
    },
  );
});
