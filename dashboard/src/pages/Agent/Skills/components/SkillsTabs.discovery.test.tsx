import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SkillsTabs from "./SkillsTabs";

const state = vi.hoisted(() => ({
  permissions: ["skills", "skill_builtin", "skill_market"],
}));
vi.mock("../../../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ role: "user", permissions: state.permissions }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("../useSkills", () => ({ useSkills: () => ({ skills: [] }) }));
vi.mock("./InstalledSkillsTab", () => ({
  default: ({ kind }: { kind: string }) => <p>installed-{kind}</p>,
}));
vi.mock("./SkillPackagesTab", () => ({ default: () => <p>packages</p> }));
vi.mock("./SkillHubTab", () => ({
  default: ({ target }: { target: { type: string } }) => (
    <p>market-{target.type}</p>
  ),
}));
beforeEach(() => {
  state.permissions = ["skills", "skill_builtin", "skill_market"];
});
describe("discovery skills navigation", () => {
  it("does not offer unavailable package management on a bridge agent", () => {
    state.permissions = ["skill_packages", "skill_market"];
    render(<SkillsTabs discovery agentId="bridge:remote" />);
    expect(
      screen.getByRole("button", { name: "capabilityCenter.mySkills" }),
    ).toBeDisabled();
  });
  it("browses market without an agent and keeps personal skills reachable", () => {
    render(<SkillsTabs discovery agentId={null} />);
    expect(screen.getByText("market-browse")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "capabilityCenter.mySkills" }),
    );
    expect(screen.getByText("skills.noAgentSelected")).toBeInTheDocument();
  });
  it("retains the selected main agent as the install destination", () => {
    render(<SkillsTabs discovery agentId="agent-one" />);
    expect(screen.getByText("market-agent")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "capabilityCenter.mySkills" }),
    );
    expect(screen.getByText("installed-custom")).toBeInTheDocument();
  });
  it("does not expose the market to users without its permission", () => {
    state.permissions = ["skill_builtin"];
    render(<SkillsTabs discovery agentId="agent-one" />);
    expect(screen.getByText("installed-builtin")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "skills.tencentSkillHub" }),
    ).toBeDisabled();
    expect(screen.queryByText("market-agent")).toBeNull();
  });
});
