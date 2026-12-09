import { StrictMode, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { useProjectTaskSubmission } from "./useProjectTaskSubmission";

const path = "/chat/project-one/thread-one";
const submission = {
  agentId: "project-one",
  threadId: "thread-one",
  text: "Summarize project sources",
};

function mount({
  state = { projectTask: submission } as object | null,
  ready = true,
  hasActivity = false,
  accepted = true,
} = {}) {
  const onSend = vi.fn().mockReturnValue(accepted);
  const onRejected = vi.fn();
  const hook = renderHook(
    (props) => ({
      pending: useProjectTaskSubmission({
        ...props,
        onSend,
        onRejected,
      }),
      location: useLocation(),
      navigate: useNavigate(),
    }),
    {
      initialProps: {
        agentId: submission.agentId,
        threadId: submission.threadId,
        ready,
        hasActivity,
      },
      wrapper: ({ children }: { children: ReactNode }) => (
        <StrictMode>
          <MemoryRouter initialEntries={[{ pathname: path, state }]}>
            {children}
          </MemoryRouter>
        </StrictMode>
      ),
    },
  );
  return { ...hook, onSend, onRejected };
}

describe("project task submission", () => {
  it("waits for the target chat, sends once in StrictMode and consumes navigation state", () => {
    const { result, rerender, onSend } = mount({ ready: false });
    expect(result.current.pending).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
    const props = { ...submission, ready: true, hasActivity: false };
    rerender(props);
    expect(onSend).toHaveBeenCalledExactlyOnceWith(submission.text);
    expect(result.current.location.pathname).toBe(path);
    expect(result.current.location.state).toBeNull();
    expect(result.current.pending).toBe(false);
    rerender(props);
    act(() => result.current.navigate(path));
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("does not submit a plain history link or an ordinary prefill", () => {
    const plain = mount({ state: null });
    expect(plain.onSend).not.toHaveBeenCalled();
    expect(plain.result.current.pending).toBe(false);
    plain.unmount();
    const prefill = mount({ state: { prefillInput: submission.text } });
    expect(prefill.onSend).not.toHaveBeenCalled();
    expect(prefill.result.current.pending).toBe(false);
  });

  it("does not replay a restored submission when the chat already has activity", () => {
    const { onSend, result } = mount({ hasActivity: true });
    expect(onSend).not.toHaveBeenCalled();
    expect(result.current.location.state).toBeNull();
  });

  it("does not send after navigating to a different agent or thread", () => {
    const { rerender, onSend, result } = mount({ ready: false });
    rerender({
      agentId: "other-agent",
      threadId: "other-thread",
      ready: true,
      hasActivity: false,
    });
    expect(onSend).not.toHaveBeenCalled();
    expect(result.current.pending).toBe(false);
  });

  it("restores the draft on rejection without retrying automatically", () => {
    const { onSend, onRejected, result } = mount({ accepted: false });
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onRejected).toHaveBeenCalledExactlyOnceWith(submission.text);
    expect(result.current.location.state).toBeNull();
  });
});
