import { afterEach, describe, expect, it } from "vitest";
import {
  readInputDraft,
  writeInputDraft,
  resetChatSessions,
  setMessages,
  getSnapshot,
} from "./chatStore";

afterEach(() => {
  resetChatSessions();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("native account chat isolation", () => {
  it("keeps H5 drafts in memory without inheriting or overwriting management drafts", () => {
    window.history.replaceState(null, "", "/chat");
    writeInputDraft("agent", "thread", "management draft");
    window.history.replaceState(null, "", "/embed/dyxz/chat/agent/thread");
    expect(readInputDraft("agent", "thread")).toBe("");
    writeInputDraft("agent", "thread", "native draft");
    expect(readInputDraft("agent", "thread")).toBe("native draft");
    resetChatSessions();
    expect(readInputDraft("agent", "thread")).toBe("");
    window.history.replaceState(null, "", "/chat");
    expect(readInputDraft("agent", "thread")).toBe("management draft");
  });
  it("clears messages cached by shared business pages on account switch", () => {
    setMessages("business-thread", [
      { id: "m", role: "user", content: "private", timestamp: 1 },
    ]);
    resetChatSessions();
    expect(getSnapshot("business-thread").messages).toEqual([]);
  });
});
