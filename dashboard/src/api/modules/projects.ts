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
export type ProjectRole = "admin" | "editor" | "viewer";
export interface ProjectMember {
  user_id: number;
  username: string;
  display_name: string | null;
  role: ProjectRole | "owner";
}
const membersPath = (id: string) =>
  "/projects/" + encodeURIComponent(id) + "/members";
export type JoinMode = "direct" | "approval";
export interface Invitation {
  project_name: string;
  inviter: string;
  member_count: number;
  expires_at: number;
  role: "editor" | "viewer";
  mode: JoinMode;
  state: "joined" | "pending" | "rejected" | null;
}
const invites = (id: string) =>
  "/projects/" + encodeURIComponent(id) + "/invitations";
export interface ProjectApplication extends Omit<ProjectMember, "role"> {
  role: Invitation["role"];
  requested_at: number;
  invitation_id: string;
}
const applications = (id: string) =>
  "/projects/" + encodeURIComponent(id) + "/applications";
export const projectsApi = {
  archive: (id: string, archived: boolean) =>
    request<void>("/projects/" + encodeURIComponent(id) + "/archive", {
      method: "PUT",
      body: JSON.stringify({ archived }),
    }),
  pin: (id: string, pinned: boolean) =>
    request<void>("/projects/" + encodeURIComponent(id) + "/pin", {
      method: "PUT",
      body: JSON.stringify({ pinned }),
    }),
  applications: (id: string, signal?: AbortSignal) =>
    request<ProjectApplication[]>(applications(id), {
      signal,
      cache: "no-store",
    }),
  review: (
    id: string,
    row: ProjectApplication,
    decision: "approve" | "reject",
  ) =>
    request<void>(applications(id) + "/" + row.user_id, {
      method: "POST",
      body: JSON.stringify({ invitation_id: row.invitation_id, decision }),
    }),
  createLink: (id: string, role: Invitation["role"], mode: JoinMode) =>
    request<{ token: string }>(invites(id), {
      method: "POST",
      body: JSON.stringify({ role, mode }),
    }),
  revokeLinks: (id: string) => request<void>(invites(id), { method: "DELETE" }),
  invitation: (
    id: string,
    token: string,
    action: "preview" | "join",
    signal?: AbortSignal,
  ) =>
    request<Invitation>(invites(id) + "/" + action, {
      method: "POST",
      body: JSON.stringify({ token }),
      signal,
    }),
  shareTask: (id: string, threadId: string, user_ids: number[]) =>
    request<void>(
      "/projects/" +
        encodeURIComponent(id) +
        "/tasks/" +
        encodeURIComponent(threadId) +
        "/members",
      { method: "PUT", body: JSON.stringify({ user_ids }) },
    ),
  candidates: (id: string, signal: AbortSignal) =>
    request<{ username: string; display_name: string | null }[]>(
      membersPath(id) + "/candidates",
      { signal, cache: "no-store" },
    ),
  members: (id: string, signal?: AbortSignal) =>
    request<ProjectMember[]>(membersPath(id), { signal, cache: "no-store" }),
  invite: (id: string, username: string, role: ProjectRole) =>
    request<void>(membersPath(id), {
      method: "PUT",
      body: JSON.stringify({ username, role }),
    }),
  removeMember: (id: string, username: string) =>
    request<void>(membersPath(id) + "?" + new URLSearchParams({ username }), {
      method: "DELETE",
    }),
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
