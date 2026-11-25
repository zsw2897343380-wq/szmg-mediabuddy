import { beforeEach, describe, expect, it, vi } from "vitest";
import { octopAgentsApi } from "./octopAgents";
import { request } from "../request";

vi.mock("../request", () => ({
  request: vi.fn().mockResolvedValue(undefined),
  requestUpload: vi.fn(),
}));
beforeEach(() => vi.clearAllMocks());
describe("MediaBuddy assistant operations use main agent endpoints", () => {
  it("loads the default expert seed", async () => {
    await octopAgentsApi.defaultExpert();
    expect(request).toHaveBeenCalledWith("/experts/default");
  });
  it("starts and stops an encoded agent id", async () => {
    await octopAgentsApi.setRunning("a/b", true);
    await octopAgentsApi.setRunning("a/b", false);
    expect(request).toHaveBeenCalledWith("/agents/a%2Fb/start", {
      method: "POST",
    });
    expect(request).toHaveBeenCalledWith("/agents/a%2Fb/stop", {
      method: "POST",
    });
  });
  it("deletes through the existing agent API", async () => {
    await octopAgentsApi.remove("a/b");
    expect(request).toHaveBeenCalledWith("/agents/a%2Fb", { method: "DELETE" });
  });
});
