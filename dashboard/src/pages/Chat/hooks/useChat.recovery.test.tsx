import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { octopThreadsApi } from "../../../api/modules/octopThreads";
import * as store from "./chatStore";
import { useChat } from "./useChat";
// Resolve the lazy history graph during collection, before fake timers start.
import "./useSessions";

const thread = "long-task-recovery";
const otherThread = "h5-other-thread";

class Socket {
  static instances: Socket[] = [];
  static OPEN = 1;
  static CONNECTING = 0;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: string[] = [];
  closeEvent = true;
  constructor() {
    Socket.instances.push(this);
    queueMicrotask(() => {
      this.readyState = 1;
      this.onopen?.();
    });
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = this.closeEvent ? 3 : 2;
    if (this.closeEvent) this.onclose?.();
  }
  frame(data: object) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
}

beforeEach(() => {
  Socket.instances = [];
  vi.stubGlobal("WebSocket", Socket);
  vi.useFakeTimers();
  window.history.replaceState(null, "", "/embed/dyxz");
  vi.spyOn(octopThreadsApi, "history").mockResolvedValue({
    thread_id: thread,
    turn_active: false,
    messages: [
      { id: "u", role: "user", content: "search for images" },
      { id: "final", role: "assistant", content: "complete search result" },
    ],
  });
});

afterEach(() => {
  cleanup();
  store.removeSession(thread);
  store.removeSession(otherThread);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

async function settleHistory() {
  await act(async () => {
    await vi.dynamicImportSettled();
  });
}

async function startSearch() {
  let sent!: Promise<void>;
  act(() => {
    store.setHistoryPage(
      thread,
      [{ id: "u", role: "user", content: "search for images", timestamp: 1 }],
      { hasMore: false, nextOffset: 25 },
    );
    sent = store.sendTurn(
      thread,
      "search for images",
      "agent",
      "",
      undefined,
      undefined,
      null,
      thread,
    );
  });
  await act(async () => {
    await Promise.resolve();
  });
  const socket = Socket.instances[0];
  act(() => {
    socket.frame({ type: "turn.started", turn_id: "search" });
    socket.frame({ type: "token", content: "partial search result" });
  });
  return { socket, sent };
}

it("keeps a background reply isolated when H5 switches to a new chat or history", async () => {
  const { result, rerender } = renderHook(
    ({ id }: { id: string | null }) => useChat(id, "agent"),
    { initialProps: { id: thread as string | null } },
  );
  const { socket } = await startSearch();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(50);
  });
  expect(result.current.isStreaming).toBe(true);
  rerender({ id: null });
  expect(result.current.isStreaming).toBe(false);
  expect(result.current.messages).toEqual([]);
  act(() => {
    store.setMessages(otherThread, [
      {
        id: "older",
        role: "assistant",
        content: "another conversation",
        timestamp: 1,
      },
    ]);
  });
  rerender({ id: otherThread });
  await act(async () => {
    socket.frame({ type: "token", content: " in the background" });
    await vi.advanceTimersByTimeAsync(50);
  });
  expect(result.current.messages.at(-1)?.content).toBe("another conversation");
  expect(result.current.isStreaming).toBe(false);
  rerender({ id: thread });
  expect(result.current.isStreaming).toBe(true);
  expect(result.current.messages.at(-1)?.content).toContain(
    "in the background",
  );
  expect(socket.sent.map((frame) => JSON.parse(frame).type)).not.toContain(
    "cancel",
  );
});

it("fetches the completed answer when the task finished during a disconnect", async () => {
  const { result } = renderHook(() => useChat(thread, "agent"));
  const { socket, sent } = await startSearch();
  await act(async () => {
    socket.close();
    await sent;
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400);
  });
  await act(async () => {
    Socket.instances[1].frame({
      type: "turn_status",
      active: false,
      thread_id: thread,
    });
    await vi.advanceTimersByTimeAsync(0);
  });
  await settleHistory();
  expect(octopThreadsApi.history).toHaveBeenCalled();
  expect(result.current.messages.at(-1)?.content).toBe(
    "complete search result",
  );
  expect(result.current.isStreaming).toBe(false);
});

it("repairs missed middle chunks after a reconnected task finishes", async () => {
  const { result } = renderHook(() => useChat(thread, "agent"));
  const { socket, sent } = await startSearch();
  await act(async () => {
    socket.close();
    await sent;
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400);
  });
  const resumed = Socket.instances[1];
  act(() => {
    resumed.frame({ type: "turn_status", active: true, thread_id: thread });
    resumed.frame({ type: "token", content: " end" });
  });
  expect(octopThreadsApi.history).not.toHaveBeenCalled();
  await act(async () => {
    resumed.frame({ type: "turn.ended", turn_id: "search" });
    await vi.advanceTimersByTimeAsync(0);
  });
  await settleHistory();
  expect(result.current.messages.at(-1)?.content).toBe(
    "complete search result",
  );
  expect(resumed.sent.map((frame) => JSON.parse(frame).type)).toEqual([
    "subscribe",
  ]);
});

it("recovers on returning to the foreground even when close never fires", async () => {
  renderHook(() => useChat(thread, "agent"));
  const { socket } = await startSearch();
  socket.closeEvent = false;
  vi.setSystemTime(Date.now() + 120_000);
  await act(async () => {
    window.dispatchEvent(new Event("pageshow"));
    await vi.advanceTimersByTimeAsync(400);
  });
  expect(Socket.instances).toHaveLength(2);
  expect(
    Socket.instances[1].sent.map((frame) => JSON.parse(frame).type),
  ).toEqual(["subscribe"]);
  expect(socket.sent.map((frame) => JSON.parse(frame).type)).not.toContain(
    "cancel",
  );
});

it("recovers a silent socket even when neither close nor a page event fires", async () => {
  renderHook(() => useChat(thread, "agent"));
  const { socket, sent } = await startSearch();
  socket.closeEvent = false;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100_400);
    await sent;
  });
  expect(Socket.instances).toHaveLength(2);
  expect(
    Socket.instances[1].sent.map((frame) => JSON.parse(frame).type),
  ).toEqual(["subscribe"]);
  expect(socket.sent.map((frame) => JSON.parse(frame).type)).not.toContain(
    "cancel",
  );
});

it("still repairs a dropped turn after an earlier history read finishes mid-turn", async () => {
  let resolveHistory!: (
    value: Awaited<ReturnType<typeof octopThreadsApi.history>>,
  ) => void;
  vi.mocked(octopThreadsApi.history).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveHistory = resolve;
      }),
  );
  const { result } = renderHook(() => useChat(thread, "agent"));
  let initial!: Promise<void>;
  act(() => {
    initial = result.current.loadHistory(thread);
  });
  await settleHistory();
  const { socket, sent } = await startSearch();
  await act(async () => {
    socket.close();
    await sent;
    await vi.advanceTimersByTimeAsync(400);
  });
  const resumed = Socket.instances[1];
  act(() => {
    resumed.frame({ type: "turn_status", active: true, thread_id: thread });
  });
  await act(async () => {
    resolveHistory({
      thread_id: thread,
      turn_active: true,
      messages: [{ id: "u", role: "user", content: "search for images" }],
    });
    await initial;
  });
  await act(async () => {
    resumed.frame({ type: "turn.ended", turn_id: "search" });
    await vi.advanceTimersByTimeAsync(0);
  });
  await settleHistory();
  expect(result.current.messages.at(-1)?.content).toBe(
    "complete search result",
  );
});

it("probes again when the network returns after reconnect retries were exhausted", async () => {
  const { result } = renderHook(() => useChat(thread, "agent"));
  const { socket, sent } = await startSearch();
  await act(async () => {
    socket.close();
    await sent;
  });
  for (let i = 0; i < 9; i++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    act(() => {
      Socket.instances.at(-1)?.close();
    });
  }
  const attempts = Socket.instances.length;
  await act(async () => {
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
  });
  await settleHistory();
  expect(Socket.instances.length).toBeGreaterThan(attempts);
  expect(result.current.messages.at(-1)?.content).toBe(
    "complete search result",
  );
});

it("stops retrying a failed history repair until the network returns", async () => {
  vi.mocked(octopThreadsApi.history).mockRejectedValue(new Error("offline"));
  const { result } = renderHook(() => useChat(thread, "agent"));
  const { socket, sent } = await startSearch();
  await act(async () => {
    socket.close();
    await sent;
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400);
  });
  await act(async () => {
    Socket.instances[1].frame({
      type: "turn_status",
      active: false,
      thread_id: thread,
    });
  });
  await settleHistory();
  expect(result.current.historyError).toBe(true);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000);
  });
  expect(octopThreadsApi.history).toHaveBeenCalledTimes(1);
  vi.mocked(octopThreadsApi.history).mockResolvedValue({
    thread_id: thread,
    messages: [{ id: "final", role: "assistant", content: "recovered" }],
  });
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  await settleHistory();
  expect(result.current.historyError).toBe(false);
  expect(result.current.messages.at(-1)?.content).toBe("recovered");
});

it("waits for history projection before replacing the incomplete answer", async () => {
  vi.mocked(octopThreadsApi.history).mockResolvedValueOnce({
    thread_id: thread,
    messages: [],
    history_loading: true,
    history_retry_after_ms: 500,
  });
  const { result } = renderHook(() => useChat(thread, "agent"));
  const { socket, sent } = await startSearch();
  await act(async () => {
    socket.close();
    await sent;
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400);
  });
  act(() => {
    Socket.instances[1].frame({
      type: "turn_status",
      active: false,
      thread_id: thread,
    });
  });
  await settleHistory();
  expect(result.current.messages.at(-1)?.content).toBe("partial search result");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  expect(result.current.messages.at(-1)?.content).toBe(
    "complete search result",
  );
});

it("does not reconnect after the user stops during the retry delay", async () => {
  renderHook(() => useChat(thread, "agent"));
  const { socket, sent } = await startSearch();
  await act(async () => {
    socket.close();
    await sent;
  });
  act(() => {
    store.cancelStream(thread);
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400);
  });
  expect(Socket.instances).toHaveLength(1);
});

it("resets the retry count after each acknowledged subscription", async () => {
  renderHook(() => useChat(thread, "agent"));
  const { socket, sent } = await startSearch();
  await act(async () => {
    socket.close();
    await sent;
  });
  for (let i = 0; i < 12; i++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(Socket.instances).toHaveLength(i + 2);
    act(() => {
      const resumed = Socket.instances.at(-1)!;
      resumed.frame({ type: "turn_status", active: true, thread_id: thread });
      resumed.close();
    });
  }
});

it.each(["/chat", "/embed/dyxz"])(
  "keeps a ten-minute search alive with heartbeats on %s",
  async (path) => {
    window.history.replaceState(null, "", path);
    renderHook(() => useChat(thread, "agent"));
    const { socket, sent } = await startSearch();
    for (let i = 0; i < 30; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000);
        socket.frame({ type: "pong" });
      });
    }
    expect(Socket.instances).toHaveLength(1);
    expect(store.getSnapshot(thread).isStreaming).toBe(true);
    await act(async () => {
      socket.frame({ type: "turn.ended", turn_id: "search" });
      await sent;
    });
  },
);
