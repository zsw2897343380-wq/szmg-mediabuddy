import type { MenuConfig } from "../../api/modules/clientMenus";
import { starterFixture } from "../../hooks/chatStarters.fixture";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Link } from "react-router-dom";
import zh from "../../locales/zh.json";
const mocks = vi.hoisted(() => ({
  native: vi.fn(),
  silent: vi.fn(),
  exchange: vi.fn(),
  agent: vi.fn(),
  create: vi.fn(),
  send: vi.fn(),
  history: vi.fn(),
  remove: vi.fn(),
  load: vi.fn(),
  session: vi.fn(),
  streaming: false,
  menus: null as MenuConfig | null,
  resume: vi.fn(),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) =>
      key
        .split(".")
        .reduce<unknown>(
          (o, k) =>
            o && typeof o === "object"
              ? (o as Record<string, unknown>)[k]
              : undefined,
          zh,
        ) || key,
    i18n: { language: "zh" },
  }),
}));
vi.mock("../../hooks/useClientMenus", () => ({
  useClientMenus: () => mocks.menus,
}));
vi.mock("../../api/modules/chatStarters", () => ({
  chatStartersApi: { published: vi.fn(async () => starterFixture) },
}));
vi.mock("./nativeLogin", async (original) => ({
  ...(await original<typeof import("./nativeLogin")>()),
  nativeCredential: (signal: AbortSignal, options: { silent?: boolean }) =>
    (options.silent ? mocks.silent : mocks.native)(signal, options),
}));
vi.mock("../../api/modules/dyxz", () => ({
  dyxzApi: { exchange: mocks.exchange },
}));
vi.mock("../../api/modules/embeddedDyxz", () => ({
  embeddedDyxzApi: { defaultAgent: mocks.agent, session: mocks.session },
}));
vi.mock("../../api/modules/octopThreads", () => ({
  octopThreadsApi: { create: mocks.create, list: mocks.history },
}));
vi.mock("../../api/modules/upload", () => ({ uploadFile: vi.fn() }));
vi.mock("../../api/modules/auth", () => ({
  isMfaChallenge: (result: { mfa_required?: boolean }) =>
    result.mfa_required === true,
}));
vi.mock("../Chat/hooks/useChat", () => ({
  useChat: () => ({
    messages: [],
    isStreaming: mocks.streaming,
    loadHistory: mocks.load,
    sendMessage: mocks.send,
    resumeHitl: mocks.resume,
  }),
}));
vi.mock("../Chat/hooks/chatStore", () => ({
  removeSession: mocks.remove,
  resetChatSessions: vi.fn(),
}));
vi.mock("../../hooks/useServerCapabilities", () => ({
  useServerCapabilities: () => ({ mobileEnabled: false }),
}));
vi.mock("./EmbeddedRoutes", () => ({
  default: () => (
    <div>
      business-page<Link to="/knowledge-bases">open-knowledge</Link>
    </div>
  ),
}));
vi.mock("./EmbeddedMessages", () => ({
  default: ({
    onDecision,
  }: {
    onDecision: (
      decisions: { type: string; message: string }[],
      policy: undefined,
      pending: string,
    ) => void;
  }) => (
    <button
      onClick={() =>
        onDecision([{ type: "respond", message: "答案" }], undefined, "pause-1")
      }
    >
      answer-question
    </button>
  ),
}));
vi.mock("./MfaVerification", () => ({
  default: ({ onComplete }: { onComplete: (r: unknown) => void }) => (
    <button
      onClick={() =>
        onComplete({ access_token: "mfa-token", expires_in: 3600 })
      }
    >
      verify-mfa
    </button>
  ),
}));
import EmbeddedPage from ".";
function EmbeddedDyxz({ path = "/" }: { path?: string }) {
  return (
    <MemoryRouter initialEntries={[path]}>
      <EmbeddedPage />
    </MemoryRouter>
  );
}
import { getEmbeddedToken, setEmbeddedToken } from "../../api/embeddedSession";
import { UNAUTHORIZED_EVENT } from "../../api/request";

beforeEach(() => {
  vi.unstubAllEnvs();
  mocks.menus = null;
  vi.clearAllMocks();
  mocks.streaming = false;
  setEmbeddedToken("");
  mocks.native.mockResolvedValue({ uid: "member-1", token: "native-1" });
  mocks.silent.mockRejectedValue(new Error("signed out"));
  mocks.exchange.mockResolvedValue({
    access_token: "octop-1",
    expires_in: 3600,
  });
  mocks.agent.mockResolvedValue({ agent_id: "private-1" });
  mocks.create.mockResolvedValue({ thread_id: "thread-1" });
  mocks.history.mockResolvedValue([]);
  mocks.session.mockResolvedValue({
    id: 1,
    username: "tester",
    role: "user",
    permissions: ["experts", "tasks", "knowledge_bases"],
  });
});
function compose(text = "请帮我写一篇新闻稿") {
  fireEvent.change(screen.getByRole("textbox", { name: "消息内容" }), {
    target: { value: text },
  });
}
function send() {
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
}
function invalidCredential() {
  return new Error(
    'Request failed: 401 - {"error":{"code":"DYXZ_INVALID_CREDENTIALS"}}',
  );
}

describe("embedded chat login gate", () => {
  it("uses an explicitly supplied local development session without the native SDK", async () => {
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_DYXZ_DEV_TOKEN", "local-test-session");
    render(<EmbeddedDyxz />);
    await waitFor(() => expect(getEmbeddedToken()).toBe("local-test-session"));
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
    expect(mocks.session).toHaveBeenCalled();
    expect(mocks.silent).not.toHaveBeenCalled();
    expect(mocks.native).not.toHaveBeenCalled();
    expect(mocks.exchange).not.toHaveBeenCalled();
  });

  it("keeps native login required outside development even if a test token is supplied", async () => {
    vi.stubEnv("DEV", false);
    vi.stubEnv("VITE_DYXZ_DEV_TOKEN", "local-test-session");
    render(<EmbeddedDyxz />);
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
    expect(mocks.native).toHaveBeenCalledOnce();
    expect(mocks.exchange).toHaveBeenCalledOnce();
    expect(getEmbeddedToken()).toBe("octop-1");
  });

  it("shows the feature entry only when published H5 configuration enables it", async () => {
    const surface = {
      menu_visible: true,
      groups: [],
      items: [
        {
          key: "chat",
          name: "",
          name_en: "",
          icon: "",
          enabled: true,
          group: null,
        },
        {
          key: "tasks",
          name: "定时任务",
          name_en: "Scheduled tasks",
          icon: "clock",
          enabled: true,
          group: null,
        },
        {
          key: "experts",
          name: "",
          name_en: "",
          icon: "",
          enabled: false,
          group: null,
        },
        {
          key: "knowledge-bases",
          name: "",
          name_en: "",
          icon: "",
          enabled: false,
          group: null,
        },
      ],
    };
    mocks.menus = { pc: surface, h5: surface };
    render(<EmbeddedDyxz />);
    fireEvent.click(screen.getByRole("button", { name: zh.embedded.features }));
    expect(
      await screen.findByRole("button", { name: "定时任务" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: zh.capabilityCenter.title }),
    ).not.toBeInTheDocument();
    expect(mocks.native).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: zh.embedded.newChat }),
    ).toBeInTheDocument();
  });

  it("allows answering a pending question even when the stream flag is still set", async () => {
    const { rerender } = render(<EmbeddedDyxz />);
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
    mocks.streaming = true;
    rerender(<EmbeddedDyxz />);
    fireEvent.click(screen.getByRole("button", { name: "answer-question" }));
    await waitFor(() =>
      expect(mocks.resume).toHaveBeenCalledWith(
        [{ type: "respond", message: "答案" }],
        undefined,
        undefined,
        undefined,
        "pause-1",
      ),
    );
  });
  it("silently exchanges an existing native login on entry without creating a chat", async () => {
    mocks.silent.mockResolvedValue({ uid: "member-1", token: "native-1" });
    render(<EmbeddedDyxz />);
    await waitFor(() => expect(getEmbeddedToken()).toBe("octop-1"));
    expect(mocks.native).not.toHaveBeenCalled();
    expect(mocks.agent).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("lets sending supersede a slow entry check and discards its late credential", async () => {
    let resolve!: (value: unknown) => void;
    mocks.silent.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render(<EmbeddedDyxz />);
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
    await act(async () => resolve({ uid: "old-member", token: "old-token" }));
    expect(mocks.exchange).toHaveBeenCalledTimes(1);
    expect(getEmbeddedToken()).toBe("octop-1");
  });
  it("uses published templates without logging a guest in and sends the capsule ID after login", async () => {
    render(<EmbeddedDyxz />);
    fireEvent.click(await screen.findByRole("button", { name: /APEC专题/ }));
    fireEvent.click(await screen.findByRole("button", { name: "会议日报" }));
    expect(
      (screen.getByRole("textbox", { name: "消息内容" }) as HTMLTextAreaElement)
        .value,
    ).toBe(starterFixture.modes[0].capsules[1].templates[0].prompt);
    expect(mocks.native).not.toHaveBeenCalled();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalled());
    expect(mocks.send.mock.calls[0][15]).toBe("apec");
  });
  it("selects the first mode while sending ordinary chat without a capsule", async () => {
    render(<EmbeddedDyxz />);
    const mode = await screen.findByRole("button", { name: /媒体助理/ });
    expect(mode).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(zh.embedded.try)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /APEC专题/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    fireEvent.click(screen.getByRole("button", { name: "开始一项任务" }));
    expect(screen.getByRole("textbox", { name: "消息内容" })).toHaveValue(
      zh.embedded.suggestions.task.prompt,
    );
    expect(mocks.native).not.toHaveBeenCalled();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
    expect(mocks.send.mock.calls[0][15]).toBe("");
  });
  it("inherits a selected scene for follow-ups without an exit scene action", async () => {
    render(<EmbeddedDyxz />);
    fireEvent.click(await screen.findByRole("button", { name: /媒体助理/ }));
    fireEvent.click(screen.getByRole("button", { name: /APEC专题/ }));
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
    expect(mocks.send.mock.calls[0][15]).toBe("apec");
    compose("继续");
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
    expect(mocks.send.mock.calls[1][15]).toBeUndefined();
    expect(screen.queryByRole("button", { name: "退出场景" })).toBeNull();
  });
  it("restores the first mode and clears the capsule when starting another chat", async () => {
    render(<EmbeddedDyxz />);
    fireEvent.click(await screen.findByRole("button", { name: /媒体助理/ }));
    fireEvent.click(screen.getByRole("button", { name: /APEC专题/ }));
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
    expect(mocks.send.mock.calls[0][15]).toBe("apec");
    fireEvent.click(screen.getByRole("button", { name: zh.embedded.newChat }));
    expect(screen.getByRole("button", { name: /媒体助理/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: /APEC专题/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
    expect(mocks.send.mock.calls[1][15]).toBe("");
  });
  it("keeps a verified business session across internal page navigation", async () => {
    mocks.silent.mockResolvedValueOnce({
      uid: "member-1",
      token: "native-1",
    });
    render(<EmbeddedDyxz path="/experts" />);
    await screen.findByText("business-page");
    fireEvent.click(screen.getByRole("link", { name: "open-knowledge" }));
    expect(screen.getByText("business-page")).toBeTruthy();
    expect(mocks.silent).toHaveBeenCalledTimes(1);
    expect(mocks.native).not.toHaveBeenCalled();
  });
  it("removes protected pages on session expiry and offers native login again", async () => {
    mocks.silent.mockResolvedValueOnce({
      uid: "member-1",
      token: "native-1",
    });
    render(<EmbeddedDyxz path="/tasks" />);
    await screen.findByText("business-page");
    act(() => {
      setEmbeddedToken("");
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    });
    expect(screen.queryByText("business-page")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "登录并继续" }));
    await screen.findByText("business-page");
    expect(mocks.silent).toHaveBeenCalledTimes(1);
    expect(mocks.native).toHaveBeenCalledTimes(1);
  });
  it("hides the feature menu and starts a new task directly", async () => {
    render(<EmbeddedDyxz />);
    expect(screen.queryByRole("button", { name: zh.embedded.menu })).toBeNull();
    expect(
      screen.queryByRole("navigation", { name: zh.embedded.features }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: zh.embedded.newChat }),
    ).toBeTruthy();
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: zh.embedded.newChat }));
    expect(screen.getByRole("heading", { name: "MediaBuddy" })).toBeTruthy();
    expect(
      (screen.getByRole("textbox", { name: "消息内容" }) as HTMLTextAreaElement)
        .value,
    ).toBe("");
  });
  it("gates direct feature links and lets a cancelled login retry", async () => {
    mocks.native.mockRejectedValueOnce(new Error("cancelled"));
    render(<EmbeddedDyxz path="/knowledge-bases" />);
    await screen.findByRole("button", { name: "登录并继续" });
    expect(screen.queryByText("business-page")).toBeNull();
    expect(screen.queryByText(zh.embedded.authenticating)).toBeNull();
    expect(mocks.silent).toHaveBeenCalledTimes(1);
    expect(mocks.native).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "登录并继续" }));
    await screen.findByRole("button", { name: "登录并继续" });
    fireEvent.click(screen.getByRole("button", { name: "登录并继续" }));
    await screen.findByText("business-page");
  });
  it("keeps the new task entry on a direct feature page", async () => {
    mocks.silent.mockResolvedValueOnce({
      uid: "member-1",
      token: "native-1",
    });
    render(<EmbeddedDyxz path="/tasks" />);
    await screen.findByText("business-page");
    expect(screen.queryByRole("button", { name: zh.embedded.menu })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: zh.embedded.newChat }));
    expect(screen.getByRole("heading", { name: "MediaBuddy" })).toBeTruthy();
  });
  it("refreshes a revoked Octop session before sending another turn", async () => {
    render(<EmbeddedDyxz />);
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
    mocks.session.mockRejectedValueOnce(
      new Error('Request failed: 401 - {"error":{"code":"AUTH_FAILED"}}'),
    );
    mocks.exchange.mockResolvedValue({
      access_token: "renewed-octop",
      expires_in: 3600,
    });
    compose("继续");
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
    expect(mocks.exchange).toHaveBeenCalledTimes(2);
    expect(getEmbeddedToken()).toBe("renewed-octop");
  });
  it("shows the guest workbench without loading SDK or authenticated APIs", () => {
    render(<EmbeddedDyxz />);
    expect(screen.getByRole("heading", { name: "MediaBuddy" })).toBeTruthy();
    expect(mocks.native).not.toHaveBeenCalled();
    expect(mocks.exchange).not.toHaveBeenCalled();
    expect(mocks.agent).not.toHaveBeenCalled();
    expect(mocks.history).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "历史任务" }));
    expect(mocks.native).not.toHaveBeenCalled();
  });
  it("authenticates on first send and sends the draft exactly once", async () => {
    render(<EmbeddedDyxz />);
    compose();
    const form = screen
      .getByRole("textbox", { name: "消息内容" })
      .closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form!);
    fireEvent.submit(form!);
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
    expect(mocks.exchange).toHaveBeenCalledWith(
      { uid: "member-1", token: "native-1" },
      expect.any(AbortSignal),
    );
    expect(mocks.send.mock.calls[0][0]).toBe("请帮我写一篇新闻稿");
    expect(mocks.send.mock.calls[0][2]).toBe("private-1");
    expect(getEmbeddedToken()).toBe("octop-1");
    expect(mocks.exchange).toHaveBeenCalledTimes(1);
  });
  it("refreshes a rejected SDK cache once and sends the original draft once", async () => {
    mocks.exchange.mockRejectedValueOnce(invalidCredential());
    mocks.native
      .mockResolvedValueOnce({ uid: "member-1", token: "stale-token" })
      .mockResolvedValueOnce({ uid: "member-1", token: "fresh-token" });
    render(<EmbeddedDyxz />);
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
    expect(mocks.native).toHaveBeenNthCalledWith(
      2,
      expect.any(AbortSignal),
      expect.objectContaining({ refresh: true }),
    );
    expect(mocks.exchange).toHaveBeenNthCalledWith(
      2,
      { uid: "member-1", token: "fresh-token" },
      expect.any(AbortSignal),
    );
    expect(mocks.send.mock.calls[0][0]).toBe("请帮我写一篇新闻稿");
    expect(screen.queryByText(/临时登录诊断/)).not.toBeInTheDocument();
  });
  it("retains the draft after a second credential rejection without looping", async () => {
    mocks.exchange.mockRejectedValue(invalidCredential());
    render(<EmbeddedDyxz />);
    compose();
    send();
    await screen.findByRole("alert");
    expect(mocks.native).toHaveBeenCalledTimes(2);
    expect(mocks.exchange).toHaveBeenCalledTimes(2);
    expect(mocks.send).not.toHaveBeenCalled();
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "请帮我写一篇新闻稿",
    );
  });
  it.each(["DYXZ_UNAVAILABLE", "DYXZ_NOT_CONFIGURED", "FORBIDDEN"])(
    "does not clear SDK caches or retry %s",
    async (code) => {
      mocks.exchange.mockRejectedValueOnce(
        new Error(`Request failed: 503 - {"error":{"code":"${code}"}}`),
      );
      render(<EmbeddedDyxz />);
      compose();
      send();
      await screen.findByRole("alert");
      expect(mocks.native).toHaveBeenCalledTimes(1);
      expect(mocks.exchange).toHaveBeenCalledTimes(1);
      expect(mocks.send).not.toHaveBeenCalled();
    },
  );
  it("does not exchange or send a late refresh result after cancellation", async () => {
    let resolve!: (value: unknown) => void;
    mocks.native
      .mockResolvedValueOnce({ uid: "member-1", token: "stale-token" })
      .mockReturnValueOnce(
        new Promise((done) => {
          resolve = done;
        }),
      );
    mocks.exchange.mockRejectedValueOnce(invalidCredential());
    render(<EmbeddedDyxz />);
    compose();
    send();
    await waitFor(() => expect(mocks.native).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await act(async () => resolve({ uid: "member-1", token: "fresh-token" }));
    expect(mocks.exchange).toHaveBeenCalledTimes(1);
    expect(mocks.send).not.toHaveBeenCalled();
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "请帮我写一篇新闻稿",
    );
  });
  it("clears the previous thread when refreshing reveals an account switch", async () => {
    render(<EmbeddedDyxz />);
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
    mocks.session.mockRejectedValueOnce(
      new Error('Request failed: 401 - {"error":{"code":"AUTH_FAILED"}}'),
    );
    mocks.exchange.mockRejectedValueOnce(invalidCredential());
    mocks.native
      .mockResolvedValueOnce({ uid: "member-1", token: "native-1" })
      .mockResolvedValueOnce({ uid: "member-2", token: "native-2" });
    mocks.agent.mockResolvedValue({ agent_id: "private-2" });
    mocks.create.mockResolvedValue({ thread_id: "thread-2" });
    compose("新账号的问题");
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
    expect(mocks.remove).toHaveBeenCalledWith("thread-1");
    expect(mocks.send.mock.calls[1][2]).toBe("private-2");
    expect(mocks.send.mock.calls[1][4]).toBe("thread-2");
  });
  it("keeps the draft when native login rejects and supports retry", async () => {
    mocks.native.mockRejectedValueOnce(new Error("cancelled"));
    render(<EmbeddedDyxz />);
    compose();
    send();
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "请帮我写一篇新闻稿",
    );
    expect(mocks.send).not.toHaveBeenCalled();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
  });
  it("never sends a late native result after the user cancels", async () => {
    let resolve!: (value: unknown) => void;
    mocks.native.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    render(<EmbeddedDyxz />);
    compose();
    send();
    expect(
      screen.queryByText(zh.embedded.authenticating),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await act(async () => resolve({ uid: "member-1", token: "native-1" }));
    expect(mocks.exchange).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "请帮我写一篇新闻稿",
    );
  });
  it("does not submit an IME confirmation Enter", async () => {
    render(<EmbeddedDyxz />);
    compose();
    fireEvent.keyDown(screen.getByRole("textbox"), {
      key: "Enter",
      isComposing: true,
    });
    fireEvent.keyDown(screen.getByRole("textbox"), {
      key: "Enter",
      keyCode: 229,
    });
    expect(mocks.native).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
  });
  it("checks native identity each send, while reusing a verified Octop session", async () => {
    render(<EmbeddedDyxz />);
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
    compose("继续");
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
    expect(mocks.native).toHaveBeenCalledTimes(2);
    expect(mocks.exchange).toHaveBeenCalledTimes(1);
  });
  it("never sends into the previous user's thread after an app account switch", async () => {
    render(<EmbeddedDyxz />);
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
    mocks.native.mockResolvedValue({ uid: "member-2", token: "native-2" });
    mocks.agent.mockResolvedValue({ agent_id: "private-2" });
    mocks.create.mockResolvedValue({ thread_id: "thread-2" });
    compose("新的问题");
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
    expect(mocks.remove).toHaveBeenCalledWith("thread-1");
    expect(mocks.send.mock.calls[1][2]).toBe("private-2");
    expect(mocks.send.mock.calls[1][4]).toBe("thread-2");
  });
  it("waits for required MFA before creating an assistant or sending", async () => {
    mocks.exchange.mockResolvedValue({
      mfa_required: true,
      methods: ["totp"],
      mfa_token: "challenge",
    });
    render(<EmbeddedDyxz />);
    compose();
    send();
    await screen.findByRole("button", { name: "verify-mfa" });
    expect(mocks.agent).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "verify-mfa" }));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
    expect(getEmbeddedToken()).toBe("mfa-token");
  });
});
