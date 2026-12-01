import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OctopAgent } from "./AgentContext";
import { AgentProvider, useAgent } from "./AgentContext";

const mocks = vi.hoisted(() => ({
  listAgents: vi.fn<() => Promise<OctopAgent[]>>(),
}));

vi.mock("../api/modules/agent", () => ({
  agentApi: { list: mocks.listAgents },
}));

vi.mock("../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ id: 1, username: "tester" }),
}));

vi.mock("../utils/permissions", () => ({
  userCan: () => false,
}));

function agent(state: string): OctopAgent {
  return {
    id: 1,
    agent_id: "summoned-expert",
    name: "召唤专家",
    description: null,
    persona_mbti: null,
    default_model: null,
    system_prompt: null,
    template_name: null,
    state,
    last_error: null,
    icon: null,
    icon_name: null,
    icon_url: null,
    color: null,
    config: {},
    is_owner: true,
  };
}

function AgentStateProbe() {
  const { agents } = useAgent();
  return <div>{agents[0]?.state ?? "empty"}</div>;
}

describe("AgentProvider runtime transition refresh", () => {
  afterEach(() => {
    vi.useRealTimers();
    mocks.listAgents.mockReset();
  });

  it("refreshes a summoned expert until it becomes running", async () => {
    vi.useFakeTimers();
    mocks.listAgents
      .mockResolvedValueOnce([agent("starting")])
      .mockResolvedValueOnce([agent("running")]);

    render(
      <AgentProvider persistSelection={false}>
        <AgentStateProbe />
      </AgentProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText("starting")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });

    expect(screen.getByText("running")).toBeInTheDocument();
    expect(mocks.listAgents).toHaveBeenCalledTimes(2);
  });
});
