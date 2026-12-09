import { request } from "../request";
import type { OctopAgent } from "../../context/AgentContext";

export interface ProjectSettings {
  name: string;
  description: string;
  system_prompt: string;
  default_model: string | null;
  visibility: "owner" | "all" | "groups";
  group_ids: string[];
  knowledge_base_ids: string[];
  mcp_servers: string[];
  skill_package_ids: string[];
}

/** Projects use the same access-checked runtime and workspace APIs as agents. */
export const projectsApi = {
  get: (id: string, signal?: AbortSignal) =>
    request<OctopAgent>(`/agents/${encodeURIComponent(id)}`, { signal }),
  create: (body: ProjectSettings) =>
    request<OctopAgent>("/agents", {
      method: "POST",
      body: JSON.stringify({ ...body, kind: "project" }),
    }),
  update: (id: string, body: ProjectSettings) =>
    request<OctopAgent>(`/agents/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
};
