import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Link, MemoryRouter } from "react-router-dom";
import { CurrentUserProvider } from "../../hooks/useCurrentUser";
import type { OctopUser } from "../../api/modules/auth";
import EmbeddedRoutes from "./EmbeddedRoutes";

vi.mock("../../context/AgentContext", () => ({
  AgentProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../context/VoiceOutputContext", () => ({
  VoiceOutputProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../context/ServiceRestartContext", () => ({
  ServiceRestartProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../context/BackupOperationContext", () => ({
  BackupOperationProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../components/ForbiddenPage", () => ({
  default: () => <p>forbidden</p>,
}));
vi.mock("../CapabilityCenter", () => ({
  default: () => (
    <div>
      capabilities<Link to="/knowledge-bases?tab=bases">knowledge-link</Link>
      <Link to="/chat/agent/thread">expert-chat</Link>
    </div>
  ),
}));
vi.mock("../Assistants", () => ({ default: () => <p>assistants</p> }));
vi.mock("../Control/CronJobs", () => ({ default: () => <p>automation</p> }));
vi.mock("../KnowledgeBases", () => ({ default: () => <p>knowledge</p> }));
vi.mock("../Control/Workbench", () => ({ default: () => <p>workbench</p> }));
vi.mock("../Chat", () => ({ default: () => <p>expert-conversation</p> }));

function mount(
  path: string,
  permissions: string[],
  publishedConnectors = false,
) {
  const user: OctopUser = {
    id: 2,
    username: "reader",
    role: "user",
    permissions,
    display_name: null,
    locale: "zh",
  };
  return render(
    <MemoryRouter
      basename="/embed/dyxz"
      initialEntries={[`/embed/dyxz${path}`]}
    >
      <CurrentUserProvider user={user} setUser={vi.fn()}>
        <EmbeddedRoutes publishedConnectors={publishedConnectors} />
      </CurrentUserProvider>
    </MemoryRouter>,
  );
}

describe("embedded shared business routes", () => {
  it.each([
    ["/experts", "experts", "capabilities"],
    ["/skills", "skills", "capabilities"],
    ["/connectors", "connector_enabled", "capabilities"],
    ["/assistants", "experts", "assistants"],
    ["/tasks", "tasks", "automation"],
    ["/knowledge-bases", "knowledge_bases", "knowledge"],
    ["/workbench/cloud", "cloud", "workbench"],
  ])(
    "renders %s with the ordinary user's permission",
    async (path, permission, text) => {
      mount(path, [permission]);
      expect(await screen.findByText(text)).toBeTruthy();
    },
  );
  it.each([
    "/experts",
    "/skills",
    "/connectors",
    "/tasks",
    "/knowledge-bases",
    "/admin/shared-skills",
  ])("denies direct access to %s without permission", async (path) => {
    mount(path, []);
    expect(await screen.findByText("forbidden")).toBeTruthy();
  });
  it("keeps links, query strings and expert conversations inside the H5 basename", async () => {
    mount("/experts", ["experts", "knowledge_bases"]);
    const knowledge = await screen.findByRole("link", {
      name: "knowledge-link",
    });
    expect(knowledge.getAttribute("href")).toBe(
      "/embed/dyxz/knowledge-bases?tab=bases",
    );
    const chat = screen.getByRole("link", { name: "expert-chat" });
    expect(chat.getAttribute("href")).toBe("/embed/dyxz/chat/agent/thread");
    fireEvent.click(chat);
    expect(await screen.findByText("expert-conversation")).toBeTruthy();
  });
});

it("allows the published H5 connector catalog without management permissions", async () => {
  mount("/connectors", [], true);
  expect(await screen.findByText("capabilities")).toBeTruthy();
});
