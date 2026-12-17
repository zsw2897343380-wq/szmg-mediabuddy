import { request } from "../request";
import type { OctopAgent } from "../../context/AgentContext";

export interface ProjectSettings {
  project_template_id?: string;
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

export interface ProjectTemplate {
  id: string;
  locale: string;
  name: string;
  description: string;
  instructions: string;
  starter: string;
  files: { path: string; content: string }[];
}

/** Projects use the same access-checked runtime and workspace APIs as agents. */
export const projectsApi = {
  templates: (signal?: AbortSignal) =>
    request<ProjectTemplate[]>("/agents/project-templates", { signal }),
  get: (id: string, signal?: AbortSignal) =>
    request<OctopAgent>(`/agents/${encodeURIComponent(id)}`, { signal }),
  create: (body: ProjectSettings) =>
    request<OctopAgent>("/agents", {
      method: "POST",
      body: JSON.stringify({ ...body, kind: "project" }),
    }),
  update: (id: string, body: ProjectSettings | Pick<ProjectSettings, "name">) =>
    request<OctopAgent>(`/agents/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
};
