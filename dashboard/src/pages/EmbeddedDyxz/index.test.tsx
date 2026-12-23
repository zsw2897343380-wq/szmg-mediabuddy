import { chatStartersApi } from "../../api/modules/chatStarters";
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
  claim: vi.fn(),
  listFiles: vi.fn(),
  document: vi.fn(),
  native: vi.fn(),
  silent: vi.fn(),
  guest: vi.fn(),
  exchange: vi.fn(),
  agent: vi.fn(),
  create: vi.fn(),
  send: vi.fn(),
  history: vi.fn(),
  remove: vi.fn(),
  load: vi.fn(),
  session: vi.fn(),
  streaming: false,
  streamingThread: null as string | null,
  cancel: vi.fn(),
  reset: vi.fn(),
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
  chatStartersApi: {
    published: vi.fn(async () => ({ ...starterFixture, modes: [] })),
    h5: vi.fn(async () => starterFixture),
  },
}));
vi.mock("./nativeLogin", async (original) => ({
  ...(await original<typeof import("./nativeLogin")>()),
  nativeCredential: (signal: AbortSignal, options: { silent?: boolean }) =>
    (options.silent ? mocks.silent : mocks.native)(signal, options),
}));
vi.mock("../../api/modules/mediaReferences", () => ({
  claimMediaReference: mocks.claim,
  prepareMediaSession: vi.fn(),
}));
vi.mock("../../api/modules/library", () => ({
  libraryApi: { list: mocks.listFiles },
}));
vi.mock("../../api/modules/referenceSources", () => ({
  referenceSources: { document: mocks.document },
}));
vi.mock("../../api/modules/dyxz", () => ({
  dyxzApi: { exchange: mocks.exchange, guest: mocks.guest },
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
  useChat: (threadId: string | null) => ({
    messages: [],
    isStreaming:
      mocks.streaming ||
      (threadId !== null && threadId === mocks.streamingThread),
    cancelStream: mocks.cancel,
    loadHistory: mocks.load,
    sendMessage: mocks.send,
    resumeHitl: mocks.resume,
  }),
}));
vi.mock("../Chat/hooks/chatStore", () => ({
  removeSession: mocks.remove,
  resetChatSessions: mocks.reset,
}));
vi.mock("../../hooks/useServerCapabilities", () => ({
  useServerCapabilities: () => ({ mobileEnabled: false }),
}));
vi.mock("./SharedCatalog", () => ({
  default: () => (
    <div>
      business-page<Link to="/knowledge-bases">open-knowledge</Link>
    </div>
  ),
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
import { useState } from "react";
import { useMediaReference } from "../../components/MediaReference";
function EmbeddedDyxz({ path = "/" }: { path?: string }) {
  return (
    <MemoryRouter initialEntries={[path]}>
      <EmbeddedPage />
    </MemoryRouter>
  );
}
import { NativeLoginError } from "./nativeLogin";
import { getEmbeddedToken, setEmbeddedToken } from "../../api/embeddedSession";
import { UNAUTHORIZED_EVENT } from "../../api/request";

beforeEach(() => {
  vi.unstubAllEnvs();
  const surface = {
    menu_visible: true,
    groups: [],
    items: [
      {
        key: "experts",
        name: "",
        name_en: "",
        icon: "",
        enabled: true,
        group: null,
      },
    ],
  };
  mocks.menus = { pc: surface, h5: surface };
  vi.clearAllMocks();
  mocks.streaming = false;
  mocks.streamingThread = null;
  setEmbeddedToken("");
  mocks.native.mockResolvedValue({ uid: "member-1", token: "native-1" });
  mocks.silent.mockRejectedValue(new Error("SDK unavailable"));
  mocks.guest.mockResolvedValue({ access_token: "visitor", expires_in: 3600 });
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
  it.each(["news", "hotspot"])(
    "loads %s data into an editable, offline-by-default reference",
    async (kind) => {
      mocks.silent.mockResolvedValueOnce({
        uid: "member-1",
        token: "native-1",
      });
      mocks.claim.mockResolvedValueOnce({
        kind,
        title: "本地资料",
        fields: { 正文: "完整正文", 热度: "5795" },
      });
      render(<EmbeddedDyxz path="/#media-reference=abc" />);
      expect(await screen.findByText("本地资料")).toBeVisible();
      expect(screen.queryByText("引用业务资料")).toBeNull();
      expect(
        screen.getByRole("checkbox", { name: "允许联网补充或核实" }),
      ).not.toBeChecked();
      expect(mocks.send).not.toHaveBeenCalled();
      compose("提炼要点");
      send();
      await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
      const sent = mocks.send.mock.calls[0][0];
      expect(sent).toContain("提炼要点");
      expect(sent).toContain("完整正文");
      expect(sent).toContain("5795");
      expect(sent).toContain('"allowWeb":false');
      expect(screen.queryByText("本地资料")).toBeNull();
    },
  );
  it("hides the business reference shortcut in an empty H5 chat", async () => {
    mocks.silent.mockResolvedValueOnce({ uid: "member-1", token: "native-1" });
    render(<EmbeddedDyxz />);
    expect(
      await screen.findByRole("textbox", { name: "消息内容" }),
    ).toBeVisible();
    expect(screen.queryByText("引用业务资料")).toBeNull();
  });
  it("adds multiple sources with the desktop shortcut, rejects duplicates and removes a single reference", async () => {
    function DesktopComposer() {
      const [text, setText] = useState("");
      const reference = useMediaReference(1, setText);
      return (
        <>
          {reference.card}
          {reference.renderPicker(true)}
          <input
            aria-label="消息内容"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button onClick={() => mocks.send(reference.format(text))}>
            发送
          </button>
        </>
      );
    }
    mocks.claim
      .mockResolvedValueOnce({
        kind: "news",
        sourceId: "n",
        title: "标题",
        fields: { 正文: "报道" },
      })
      .mockResolvedValueOnce({
        kind: "review",
        sourceId: "v",
        title: "审核",
        fields: { 意见: "整改" },
      });
    mocks.listFiles.mockResolvedValue({
      items: [{ kind: "file", id: "doc", name: "plan.md" }],
      total: 1,
    });
    mocks.document.mockResolvedValue({
      title: "plan.md",
      content: "项目内容",
      truncated: false,
    });
    render(
      <MemoryRouter initialEntries={["/#media-reference=abc"]}>
        <DesktopComposer />
      </MemoryRouter>,
    );
    await screen.findByText("标题");
    compose("我的问题");
    fireEvent.click(screen.getByText("引用业务资料"));
    const file = await screen.findByRole("button", { name: "plan.md" });
    fireEvent.click(file);
    await screen.findByText(/已添加.*plan.md/);
    fireEvent.click(file);
    await screen.findByText("此资料已添加");
    fireEvent.click(screen.getByText("视频审核"));
    const frame = (await screen.findByTitle("视频审核")) as HTMLIFrameElement;
    const message = {
      source: frame.contentWindow,
      data: { type: "octop.reference", id: "a".repeat(32) },
    };
    fireEvent(
      window,
      new MessageEvent("message", {
        ...message,
        origin: "https://other.example",
      }),
    );
    expect(mocks.claim).toHaveBeenCalledTimes(1);
    fireEvent(
      window,
      new MessageEvent("message", {
        ...message,
        origin: window.location.origin,
      }),
    );
    await screen.findByText(/已添加.*审核/);
    fireEvent.click(screen.getByText("完成"));
    expect(screen.getByDisplayValue("我的问题")).toBeVisible();
    fireEvent.click(screen.getAllByLabelText("移除引用")[0]);
    await waitFor(() => expect(screen.queryByText("标题")).toBeNull());
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
    const text = mocks.send.mock.calls[0][0];
    expect(text).toContain("项目内容");
    expect(text).toContain("整改");
    expect(text).not.toContain("报道");
    expect(text).toContain('"allowWeb":false');
  });
  it("blocks sending an expired reference until it is removed", async () => {
    mocks.silent.mockResolvedValueOnce({ uid: "member-1", token: "native-1" });
    mocks.claim.mockRejectedValueOnce(new Error("expired"));
    render(<EmbeddedDyxz path="/#media-reference=expired" />);
    await screen.findByText(/引用已过期/);
    compose("普通消息");
    expect(screen.getByRole("button", { name: "发送" })).toBeDisabled();
    fireEvent.click(screen.getByText("移除引用"));
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
    expect(mocks.send.mock.calls[0][0]).toBe("普通消息");
  });
  it("prefills a news analysis request without sending it", async () => {
    const title = "深圳社区便民服务观察";
    const query = new URLSearchParams({ "news-analysis": title });
    render(<EmbeddedDyxz path={`/#${query}`} />);

    expect(
      await screen.findByRole("textbox", { name: "消息内容" }),
    ).toHaveValue(
      `请汇总并分析这条资讯，提炼新闻要点及可延伸的选题：${title}。`,
    );
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("prefills a hotspot analysis request without sending it", async () => {
    const title = "城市公共交通调整 & 出行";
    const query = new URLSearchParams({ "hotspot-analysis": title });
    render(<EmbeddedDyxz path={`/#${query}`} />);

    expect(
      await screen.findByRole("textbox", { name: "消息内容" }),
    ).toHaveValue(`请分析热点事件「${title}」的传播趋势，并提供选题建议。`);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it.each(["/", "/tasks"])(
    "requires client sign-in on %s and rechecks on resume",
    async (path) => {
      mocks.silent.mockRejectedValueOnce(new NativeLoginError("signedOut"));
      render(<EmbeddedDyxz path={path} />);
      expect(await screen.findByRole("alert")).toHaveTextContent(
        zh.embedded.signedOut,
      );
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(mocks.guest).not.toHaveBeenCalled();
      expect(chatStartersApi.published).not.toHaveBeenCalled();
      expect(chatStartersApi.h5).not.toHaveBeenCalled();
      expect(mocks.exchange).not.toHaveBeenCalled();
      mocks.silent.mockResolvedValueOnce({
        uid: "member-1",
        token: "native-1",
      });
      fireEvent(document, new Event("visibilitychange"));
      await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
      expect(mocks.exchange).toHaveBeenCalledOnce();
    },
  );
  it("refreshes group visibility after a fresh login for the same user", async () => {
    mocks.silent.mockResolvedValueOnce({ uid: "member-1", token: "native-1" });
    render(<EmbeddedDyxz />);
    expect(
      await screen.findByRole("button", { name: /APEC专题/ }),
    ).toBeVisible();
    mocks.silent.mockResolvedValueOnce({ uid: "member-1", token: "native-2" });
    vi.mocked(chatStartersApi.h5).mockResolvedValueOnce({
      ...starterFixture,
      modes: [],
    });
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(chatStartersApi.h5).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /APEC专题/ })).toBeNull(),
    );
  });
  it("checks the native account when the welcome page returns to the foreground", async () => {
    render(<EmbeddedDyxz />);
    await waitFor(() => expect(mocks.silent).toHaveBeenCalledOnce());
    mocks.silent.mockResolvedValueOnce({ uid: "member-1", token: "native-1" });
    fireEvent(document, new Event("visibilitychange"));
    expect(
      await screen.findByRole("button", { name: /APEC专题/ }),
    ).toBeVisible();
    mocks.silent.mockResolvedValueOnce({ uid: "member-2", token: "native-2" });
    mocks.session.mockResolvedValueOnce({ id: 2, username: "other" });
    vi.mocked(chatStartersApi.h5).mockResolvedValueOnce({
      ...starterFixture,
      modes: [],
    });
    fireEvent(document, new Event("visibilitychange"));
    expect(screen.queryByRole("button", { name: /APEC专题/ })).toBeNull();
    await waitFor(() => expect(chatStartersApi.h5).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("button", { name: /APEC专题/ })).toBeNull();
    expect(mocks.native).not.toHaveBeenCalled();
  });
  it("does not send the previous account's capsule after switching", async () => {
    mocks.silent.mockResolvedValueOnce({ uid: "member-1", token: "native-1" });
    render(<EmbeddedDyxz />);
    expect(
      await screen.findByRole("button", { name: /APEC专题/ }),
    ).toHaveAttribute("aria-pressed", "true");
    mocks.native.mockResolvedValueOnce({ uid: "member-2", token: "native-2" });
    mocks.session.mockResolvedValueOnce({ id: 2, username: "other" });
    vi.mocked(chatStartersApi.h5).mockResolvedValueOnce({
      ...starterFixture,
      modes: [],
    });
    compose();
    send();
    await waitFor(() => expect(chatStartersApi.h5).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("button", { name: /APEC专题/ })).toBeNull();
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("opens an allowed link after silent login without a chat turn", async () => {
    mocks.silent.mockResolvedValueOnce({ uid: "member-1", token: "native-1" });
    const config = structuredClone(starterFixture);
    config.modes[0].capsules[0].h5_url = "https://example.com/business";
    config.modes[0].capsules[0].templates = [];
    vi.mocked(chatStartersApi.h5).mockResolvedValueOnce(config);
    render(<EmbeddedDyxz />);
    const link = await screen.findByRole("link", {
      name: new RegExp(config.modes[0].capsules[0].name),
    });
    expect(link).toHaveAttribute("href", "https://example.com/business");
    expect(link).toHaveAttribute("target", "_self");
    expect(link).not.toHaveAttribute("aria-pressed");
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
    expect(mocks.native).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /APEC专题/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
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
    mocks.silent.mockResolvedValue({ uid: "member-1", token: "native-1" });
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
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "定时任务" })).toBeEnabled(),
    );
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
  it("uses allowed templates and sends the capsule ID after login", async () => {
    mocks.silent.mockResolvedValueOnce({ uid: "member-1", token: "native-1" });
    render(<EmbeddedDyxz />);
    expect(
      await screen.findByRole("button", { name: /APEC专题/ }),
    ).toHaveAttribute("aria-pressed", "true");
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
  it("allows clearing the default capsule to send ordinary chat", async () => {
    mocks.silent.mockResolvedValueOnce({ uid: "member-1", token: "native-1" });
    render(<EmbeddedDyxz />);
    const mode = await screen.findByRole("button", { name: /媒体助理/ });
    expect(mode).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(zh.embedded.try)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /APEC专题/ }));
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
    mocks.silent.mockResolvedValueOnce({ uid: "member-1", token: "native-1" });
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
  it("uses the selected H5 mode default and respects manual choices", async () => {
    mocks.silent.mockResolvedValueOnce({ uid: "member-1", token: "native-1" });
    render(<EmbeddedDyxz />);
    fireEvent.click(await screen.findByRole("button", { name: /深圳动态/ }));
    expect(screen.getByRole("button", { name: /深圳动态/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: /新闻采编/ }));
    expect(screen.getByRole("button", { name: /稿件写作/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "撰写新闻稿" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /新闻采编/ }));
    expect(screen.getByRole("button", { name: /APEC专题/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });
  it.each(["", "missing", "shenzhen"])(
    "does not substitute another capsule for unavailable default '%s'",
    async (id) => {
      mocks.silent.mockResolvedValueOnce({
        uid: "member-1",
        token: "native-1",
      });
      const config = structuredClone(starterFixture);
      config.modes[0].default_capsule_id = id;
      config.modes[0].capsules[0].h5_url = "https://example.com/business";
      vi.mocked(chatStartersApi.h5).mockResolvedValueOnce(config);
      render(<EmbeddedDyxz />);
      expect(
        await screen.findByRole("button", { name: /APEC专题/ }),
      ).toHaveAttribute("aria-pressed", "false");
      expect(
        screen.getByRole("button", { name: "开始一项任务" }),
      ).toBeVisible();
    },
  );
  it("restores the first mode and its default capsule when starting another chat", async () => {
    mocks.silent.mockResolvedValueOnce({ uid: "member-1", token: "native-1" });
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
      "true",
    );
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
    expect(mocks.send.mock.calls[1][15]).toBe("apec");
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
  it("validates login at entry before enabling menus and shares it across home and business pages", async () => {
    const surface = {
      menu_visible: true,
      groups: [],
      items: [
        {
          key: "tasks",
          name: "定时任务",
          name_en: "Scheduled tasks",
          icon: "clock",
          enabled: true,
          group: null,
        },
      ],
    };
    mocks.menus = { pc: surface, h5: surface };
    let resolveNative!: (value: unknown) => void;
    let resolveSession!: (value: unknown) => void;
    mocks.silent.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveNative = resolve;
      }),
    );
    mocks.session.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSession = resolve;
      }),
    );
    render(<EmbeddedDyxz />);
    fireEvent.click(screen.getByRole("button", { name: zh.embedded.features }));
    const entry = await screen.findByRole("button", { name: "定时任务" });
    expect(entry).toBeDisabled();
    await act(async () =>
      resolveNative({ uid: "member-1", token: "native-1" }),
    );
    await waitFor(() => expect(mocks.session).toHaveBeenCalledOnce());
    expect(getEmbeddedToken()).toBe("octop-1");
    expect(entry).toBeDisabled();
    expect(screen.queryByText("business-page")).toBeNull();
    await act(async () =>
      resolveSession({
        id: 1,
        username: "tester",
        role: "user",
        permissions: ["tasks"],
      }),
    );
    const authorizedEntry = screen.getByRole("button", { name: "定时任务" });
    expect(authorizedEntry).toBeEnabled();
    fireEvent.click(authorizedEntry);
    await screen.findByText("business-page");
    fireEvent.click(screen.getByRole("button", { name: zh.embedded.home }));
    fireEvent.click(screen.getByRole("button", { name: zh.embedded.features }));
    fireEvent.click(await screen.findByRole("button", { name: "定时任务" }));
    await screen.findByText("business-page");
    expect(getEmbeddedToken()).toBe("octop-1");
    expect(mocks.silent).toHaveBeenCalledOnce();
    expect(mocks.exchange).toHaveBeenCalledOnce();
    expect(mocks.session).toHaveBeenCalledOnce();
    expect(mocks.native).not.toHaveBeenCalled();
  });
  it("silently renews the entry session while on the home page", async () => {
    mocks.silent.mockResolvedValue({ uid: "member-1", token: "native-1" });
    render(<EmbeddedDyxz />);
    await waitFor(() => expect(getEmbeddedToken()).toBe("octop-1"));
    mocks.exchange.mockResolvedValue({
      access_token: "renewed-octop",
      expires_in: 3600,
    });
    act(() => window.dispatchEvent(new Event(UNAUTHORIZED_EVENT)));
    await waitFor(() => expect(getEmbeddedToken()).toBe("renewed-octop"));
    expect(mocks.silent).toHaveBeenCalledTimes(2);
    expect(mocks.native).not.toHaveBeenCalled();
    expect(screen.queryByText(zh.embedded.sessionExpired)).toBeNull();
  });
  it("silently renews an expired business session without a login prompt", async () => {
    mocks.silent.mockResolvedValue({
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
    expect(screen.queryByRole("button", { name: "登录并继续" })).toBeNull();
    expect(screen.queryByText(zh.embedded.sessionExpired)).toBeNull();
    await screen.findByText("business-page");
    expect(mocks.silent).toHaveBeenCalledTimes(2);
    expect(mocks.native).not.toHaveBeenCalled();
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
  it.each(["newChat", "back"] as const)(
    "allows %s during a reply and sends the next message to a new thread",
    async (entry) => {
      const { rerender } = render(<EmbeddedDyxz />);
      compose();
      send();
      await waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
      mocks.streamingThread = "thread-1";
      rerender(<EmbeddedDyxz />);
      const button = screen.getByRole("button", { name: zh.embedded[entry] });
      expect(button).toBeEnabled();
      fireEvent.click(button);
      expect(screen.getByRole("heading", { name: "MediaBuddy" })).toBeTruthy();
      mocks.create.mockResolvedValueOnce({ thread_id: "thread-2" });
      compose("另一项任务");
      send();
      await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
      expect(mocks.send.mock.calls[1][4]).toBe("thread-2");
      expect(mocks.cancel).not.toHaveBeenCalled();
      expect(mocks.remove).not.toHaveBeenCalled();
      expect(mocks.reset).not.toHaveBeenCalled();
    },
  );

  it("opens history and switches away and back while the original reply continues", async () => {
    mocks.history.mockResolvedValue([
      { thread_id: "thread-1", title: "正在回复的任务", owned: true },
      { thread_id: "older-thread", title: "历史任务内容", owned: true },
      { thread_id: "foreign-thread", title: "其他人的任务", owned: false },
    ]);
    const { rerender } = render(<EmbeddedDyxz />);
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
    mocks.streamingThread = "thread-1";
    rerender(<EmbeddedDyxz />);
    compose("不能重复发送");
    fireEvent.submit(screen.getByRole("textbox").closest("form")!);
    expect(mocks.send).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: zh.embedded.history }));
    const older = await screen.findByRole("button", { name: "历史任务内容" });
    await waitFor(() => expect(older).toBeEnabled());
    expect(mocks.history).toHaveBeenCalledWith("private-1");
    expect(screen.queryByRole("button", { name: "其他人的任务" })).toBeNull();
    fireEvent.click(older);
    await waitFor(() =>
      expect(mocks.load).toHaveBeenLastCalledWith("older-thread"),
    );
    fireEvent.click(screen.getByRole("button", { name: zh.embedded.history }));
    const original = await screen.findByRole("button", {
      name: "正在回复的任务",
    });
    await waitFor(() => expect(original).toBeEnabled());
    fireEvent.click(original);
    await waitFor(() =>
      expect(mocks.load).toHaveBeenLastCalledWith("thread-1"),
    );
    expect(
      screen.getByRole("button", { name: zh.embedded.stop }),
    ).toBeEnabled();
    expect(mocks.cancel).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.reset).not.toHaveBeenCalled();
  });

  it.each(["/experts", "/projects", "/tasks", "/library", "/knowledge-bases"])(
    "silently authenticates %s without flashing a login button or message",
    async (path) => {
      let resolve!: (value: unknown) => void;
      mocks.silent.mockReturnValueOnce(
        new Promise((done) => {
          resolve = done;
        }),
      );
      render(<EmbeddedDyxz path={path} />);
      expect(screen.queryByText("business-page")).toBeNull();
      expect(screen.queryByRole("button", { name: "登录并继续" })).toBeNull();
      expect(screen.queryByText(zh.embedded.loginRequired)).toBeNull();
      expect(screen.queryByText(zh.embedded.authenticating)).toBeNull();
      await act(async () => resolve({ uid: "member-1", token: "native-1" }));
      await screen.findByText("business-page");
      expect(mocks.silent).toHaveBeenCalledTimes(1);
      expect(mocks.native).not.toHaveBeenCalled();
    },
  );
  it("uses the shared browser guest only outside the client", async () => {
    mocks.silent.mockRejectedValueOnce(new NativeLoginError("outside"));
    mocks.native.mockRejectedValueOnce(new NativeLoginError("outside"));
    mocks.session.mockResolvedValue({
      id: 2,
      username: "h5_guest",
      role: "user",
      permissions: [],
    });
    render(<EmbeddedDyxz />);
    await waitFor(() => expect(getEmbeddedToken()).toBe("visitor"));
    expect(screen.queryByText(/共享访客账号/)).toBeNull();
    compose();
    send();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
    expect(mocks.guest).toHaveBeenCalledOnce();
    expect(mocks.exchange).not.toHaveBeenCalled();
  });
  it("does not use guest login or load protected pages on SDK failure", async () => {
    render(<EmbeddedDyxz path="/tasks" />);
    await waitFor(() => expect(mocks.silent).toHaveBeenCalledOnce());
    expect(screen.queryByText("business-page")).toBeNull();
    expect(screen.queryByRole("button", { name: "登录并继续" })).toBeNull();
    expect(screen.queryByText(zh.embedded.loginRequired)).toBeNull();
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(mocks.guest).not.toHaveBeenCalled();
    expect(mocks.native).not.toHaveBeenCalled();
    expect(mocks.exchange).not.toHaveBeenCalled();
  });
  it("requires MFA before using the native login session", async () => {
    mocks.silent.mockResolvedValue({ uid: "member-1", token: "native-1" });
    mocks.exchange.mockResolvedValue({
      mfa_required: true,
      methods: ["totp"],
      mfa_token: "challenge",
    });
    render(<EmbeddedDyxz path="/tasks" />);
    await waitFor(() => expect(mocks.exchange).toHaveBeenCalledOnce());
    expect(screen.queryByText("business-page")).toBeNull();
    expect(
      await screen.findByRole("button", { name: "verify-mfa" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "登录并继续" })).toBeNull();
    expect(getEmbeddedToken()).toBe("");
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
  it("does not invoke interactive login or load history during the entry check", () => {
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
