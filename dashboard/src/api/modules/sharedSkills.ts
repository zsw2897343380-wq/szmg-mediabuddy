import { request, requestUpload } from "../request";

export interface SharedSkill {
  slug: string;
  name: string;
  description: string;
  category: string;
  primary_category: string;
  published: boolean;
  source: "upload" | "builtin";
  archive_backed: boolean;
  icon_url?: string;
  created_by: string;
  updated_at: number;
}
export interface SharedSkillDetail extends SharedSkill {
  body: string;
  raw: string;
}
export interface SharedSkillListing {
  primary_category: string;
  category: string;
  published: boolean;
  raw?: string;
  files?: { path: string; content_base64: string }[];
}
export interface BuiltinSharedSkill extends SharedSkill {
  conflict: boolean;
}
export const sharedSkillsApi = {
  uploadAvatar: (slug: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    return requestUpload<SharedSkill>(
      `/shared-skills/management/skills/${encodeURIComponent(slug)}/avatar`,
      body,
    );
  },
  managementDetail: (slug: string) =>
    request<SharedSkillDetail>(
      `/shared-skills/management/skills/${encodeURIComponent(slug)}`,
      { cache: "no-store" },
    ),
  management: () =>
    request<SharedSkill[]>("/shared-skills/management/skills", {
      cache: "no-store",
    }),
  builtins: () =>
    request<BuiltinSharedSkill[]>("/shared-skills/management/builtins", {
      cache: "no-store",
    }),
  updateListing: (slug: string, body: SharedSkillListing) =>
    request(`/shared-skills/management/skills/${encodeURIComponent(slug)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  publishBuiltin: (slug: string, body: SharedSkillListing) =>
    request(`/shared-skills/management/builtins/${encodeURIComponent(slug)}`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  catalog: () =>
    request<SharedSkill[]>("/shared-skills", { cache: "no-store" }),
  getSkill: (slug: string) =>
    request<SharedSkillDetail>(`/shared-skills/${encodeURIComponent(slug)}`),
  createSkill: (body: {
    category: string;
    primary_category: string;
    published: boolean;
    slug: string;
    files: { path: string; content_base64: string }[];
    overwrite: boolean;
  }) =>
    request("/shared-skills", { method: "POST", body: JSON.stringify(body) }),
  importSkill: (body: {
    category: string;
    primary_category: string;
    published: boolean;
    bundle_url: string;
    overwrite: boolean;
  }) =>
    request("/shared-skills/import", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  install: (agentId: string, slug: string) =>
    request(
      `/shared-skills/${encodeURIComponent(slug)}/install/${encodeURIComponent(
        agentId,
      )}`,
      { method: "POST" },
    ),
  listAgentSkills: (agentId: string) =>
    request<
      Array<{
        slug?: string;
        name: string;
        kind?: string;
        enabled?: boolean;
        description?: string;
      }>
    >(`/agents/${encodeURIComponent(agentId)}/skills`, { cache: "no-store" }),
};
