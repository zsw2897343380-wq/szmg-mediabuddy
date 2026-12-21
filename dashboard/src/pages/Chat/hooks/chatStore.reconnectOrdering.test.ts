import { withReference } from "../../../utils/mediaReference";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as store from "./chatStore";
import { onCompletedLocalTurn } from "./completedLocalTurn";
import { clearInflightTail } from "../utils/inflightTranscriptCache";

const session = "reconnect-ordering";
class Socket {
  static instances: Socket[] = [];
  static OPEN = 1;
  static autoOpen = true;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: string[] = [];
  constructor() {
    Socket.instances.push(this);
    if (!Socket.autoOpen) return;
    queueMicrotask(() => {
      this.readyState = 1;
      this.onopen?.();
    });
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  frame(data: object) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
}

beforeEach(() => {
  Socket.instances = [];
  Socket.autoOpen = true;
  vi.stubGlobal("WebSocket", Socket);
});

it("ends an H5 connection attempt that never opens with a visible error", async () => {
  vi.useFakeTimers();
  Socket.autoOpen = false;
  window.history.replaceState(null, "", "/embed/dyxz");
  const send = store.sendTurn(
    session,
    "question",
    "agent",
    "",
    undefined,
    undefined,
    null,
    session,
  );
  await vi.advanceTimersByTimeAsync(100500);
  await send;
  expect(store.getSnapshot(session).isStreaming).toBe(false);
  expect(store.getSnapshot(session).messages.at(-1)?.errorInfo?.code).toBe(
    "ws_error",
  );
});
afterEach(() => {
  store.removeSession(session);
  clearInflightTail(session);
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

it("reconnects a half-open H5 stream without resending the message or cancelling the turn", async () => {
  vi.useFakeTimers();
  window.history.replaceState(null, "", "/embed/dyxz");
  const send = store.sendTurn(
    session,
    "question",
    "agent",
    "",
    undefined,
    undefined,
    null,
    session,
  );
  await Promise.resolve();
  const old = Socket.instances[0];
  old.frame({ type: "turn.started", turn_id: "running" });
  old.frame({ type: "token", content: "partial" });
  await vi.advanceTimersByTimeAsync(100500);
  await send;
  expect(old.readyState).toBe(3);
  expect(Socket.instances).toHaveLength(2);
  const resumed = Socket.instances[1];
  expect(resumed.sent.map((frame) => JSON.parse(frame).type)).toContain(
    "subscribe",
  );
  expect(resumed.sent.map((frame) => JSON.parse(frame).type)).not.toContain(
    "user_turn",
  );
  expect(old.sent.map((frame) => JSON.parse(frame).type)).not.toContain(
    "cancel",
  );
  resumed.frame({ type: "turn_status", active: false, thread_id: session });
  expect(store.getSnapshot(session).isStreaming).toBe(false);
});

it("keeps a healthy H5 stream open while heartbeat replies arrive", async () => {
  vi.useFakeTimers();
  window.history.replaceState(null, "", "/embed/dyxz");
  const send = store.sendTurn(
    session,
    "question",
    "agent",
    "",
    undefined,
    undefined,
    null,
    session,
  );
  await Promise.resolve();
  const socket = Socket.instances[0];
  socket.frame({ type: "turn.started", turn_id: "running" });
  for (let i = 0; i < 6; i++) {
    await vi.advanceTimersByTimeAsync(20000);
    socket.frame({ type: "pong" });
  }
  expect(Socket.instances).toHaveLength(1);
  expect(store.getSnapshot(session).isStreaming).toBe(true);
  socket.frame({ type: "turn.ended", turn_id: "running" });
  await send;
});

it.each([
  ["complete", 1],
  ["failed", 0],
  ["paused", 0],
  ["other", 0],
  ["empty", 0],
  ["team", 0],
  ["cancelled", 0],
] as const)(
  "reports an owned, successful response once (%s)",
  async (kind, count) => {
    const completed = vi.fn();
    const off = onCompletedLocalTurn(completed);
    try {
      store.setSessionTeamRoom(session, kind === "team");
      const pending = store.sendTurn(
        session,
        "question",
        "agent",
        "",
        undefined,
        undefined,
        null,
        session,
        null,
        null,
        null,
        undefined,
        undefined,
        undefined,
        null,
        "mine",
      );
      await Promise.resolve();
      const socket = Socket.instances[0];
      const tag = { thread_id: session, turn_id: "t1" };
      socket.frame({ type: "turn.started", ...tag });
      socket.frame({
        type: "user",
        thread_id: session,
        message_id: kind === "other" ? "other" : "mine",
        author: { user_id: 12 },
        content: "question",
      });
      if (kind !== "empty")
        socket.frame({ type: "token", ...tag, content: "useful reply" });
      socket.frame({ type: "done", ...tag });
      expect(completed).not.toHaveBeenCalled();
      if (kind === "cancelled") {
        vi.stubGlobal("BASE_URL", "");
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
        store.cancelStream(session);
      }
      const ended = {
        type: "turn.ended",
        ...tag,
        failed: kind === "failed" || null,
        hitl_paused: kind === "paused",
      };
      socket.frame(ended);
      socket.frame(ended);
      await pending;
      expect(completed).toHaveBeenCalledTimes(count);
      if (count) expect(completed).toHaveBeenCalledWith(session, 12);
    } finally {
      off();
    }
  },
);

it("ignores late frames and close events from a replaced socket", async () => {
  const first = store.sendTurn(
    session,
    "first",
    "agent",
    "",
    undefined,
    undefined,
    null,
    session,
  );
  await Promise.resolve();
  const old = Socket.instances[0];
  old.frame({ type: "turn.started", turn_id: "old" });
  old.frame({ type: "token", content: "first reply" });
  old.frame({ type: "turn.ended", turn_id: "old" });
  await first;
  store.appendUserMessage(session, {
    id: "new-user",
    role: "user",
    content: "next",
    timestamp: 1,
  });
  const second = store.sendTurn(
    session,
    "second",
    "agent",
    "",
    undefined,
    undefined,
    null,
    session,
  );
  await Promise.resolve();
  const current = Socket.instances[1];
  current.frame({
    type: "turn.started",
    turn_id: "new",
  });
  old.frame({ type: "token", content: "ghost old reply" });
  old.frame({ type: "turn.ended", turn_id: "old" });
  old.close();
  current.frame({ type: "turn.ended", turn_id: "old" });
  expect(store.getSnapshot(session).activeTurnId).toBe("new");
  expect(store.getSnapshot(session).isStreaming).toBe(true);
  expect(
    store.getSnapshot(session).messages.find((m) => m.id === "new-user")
      ?.localPending,
  ).toBe(true);
  current.frame({ type: "token", content: "second reply" });
  current.frame({ type: "turn.ended", turn_id: "new" });
  await second;
  expect(store.getSnapshot(session).messages.map((m) => m.content)).toEqual([
    "first reply",
    "next",
    "second reply",
  ]);
});

it("seals a restored streaming bubble when the turn is already idle", async () => {
  store.setMessages(session, [
    {
      id: "u",
      role: "user",
      content: "问题",
      timestamp: 1,
      turnId: "turn-a",
    },
    {
      id: "a",
      role: "assistant",
      content: "半截",
      status: "streaming",
      timestamp: 2,
      turnId: "turn-a",
    },
  ]);
  const pending = store.attachThread(session, "agent", session);
  await pending;
  Socket.instances[0].frame({
    type: "turn_status",
    active: false,
    thread_id: session,
  });
  expect(store.getSnapshot(session).messages[1]?.status).toBe("done");
  expect(store.getSnapshot(session).isStreaming).toBe(false);
});

it("stays idle when subscribe replays a turn parked at an approval", async () => {
  store.setMessages(session, [
    { id: "u", role: "user", content: "问题", timestamp: 1 },
  ]);
  await store.attachThread(session, "agent", session);
  const socket = Socket.instances[0];
  socket.frame({ type: "turn_status", active: false, thread_id: session });
  socket.frame({
    type: "steer.queue_snapshot",
    seq: 1,
    turn_id: "parked",
    queue_length: 0,
    continuation_count: 0,
    items: [],
    thread_id: session,
  });
  socket.frame({
    type: "turn.resumed",
    turn_id: "parked",
    seq: 1,
    phase: "hitl_paused",
    thread_id: session,
  });
  expect(store.getSnapshot(session).isStreaming).toBe(false);
  expect(store.getSnapshot(session).activeTurnId).toBe("parked");
});

it("reconnects by subscribing without resending the user message", async () => {
  vi.useFakeTimers();
  const sent = store.sendTurn(
    session,
    "question",
    "agent",
    "",
    undefined,
    undefined,
    null,
    session,
  );
  await Promise.resolve();
  const old = Socket.instances[0];
  old.frame({ type: "token", content: "first" });
  old.close();
  await sent;
  await vi.advanceTimersByTimeAsync(400);
  const resumed = Socket.instances[1];
  expect(resumed).toBeDefined();
  expect(resumed.sent.map((row) => JSON.parse(row).type)).toEqual([
    "subscribe",
  ]);
  resumed.frame({
    type: "turn_status",
    active: true,
    thread_id: session,
  });
  old.frame({ type: "token", content: "ghost" });
  resumed.frame({ type: "token", content: " second" });
  resumed.frame({ type: "done" });
  expect(store.getSnapshot(session).messages.at(-1)?.content).toBe(
    "first second",
  );
  expect(store.getSnapshot(session).isStreaming).toBe(false);
});

it.each([false, true])(
  "sends the reference snapshot and scopes the tool restriction (allowWeb=%s)",
  async (allowWeb) => {
    const text = withReference(
      "分析",
      [
        { kind: "hotspot", title: "事件", fields: { 热度: "536" } },
        { kind: "news", title: "新闻", fields: { 正文: "报道材料" } },
      ],
      allowWeb,
    );
    const send = store.sendTurn(
      session,
      text,
      "agent",
      "",
      undefined,
      undefined,
      null,
      session,
    );
    await Promise.resolve();
    const socket = Socket.instances[0];
    const turn = socket.sent
      .map((frame) => JSON.parse(frame))
      .find((frame) => frame.type === "user_turn");
    expect(turn.reference_only).toBe(allowWeb ? undefined : true);
    expect(JSON.stringify(turn)).toContain("536");
    expect(JSON.stringify(turn)).toContain("报道材料");
    socket.frame({ type: "turn.end" });
    store.removeSession(session);
    await send;
  },
);
