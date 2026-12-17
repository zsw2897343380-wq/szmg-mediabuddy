import { request } from "../request";
import type { OctopAgent } from "../../context/AgentContext";

export const referenceSources = {
  projects: async (signal: AbortSignal) =>
    (await request<OctopAgent[]>("/agents", { signal })).filter(
      (a) => a.kind === "project",
    ),
  document: (id: string, path?: string, signal?: AbortSignal) =>
    request<{ title: string; content: string; truncated: boolean }>(
      path === undefined
        ? "/library/items/" + encodeURIComponent(id) + "/reference"
        : "/library/artifacts/reference?" +
            new URLSearchParams({ agent_id: id, path }),
      { signal, cache: "no-store" },
    ),
};
