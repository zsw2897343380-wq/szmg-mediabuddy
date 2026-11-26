import { request } from "../request";

export interface SharedSkill {
  slug: string;
  name: string;
  description: string;
  category: string;
  icon_url?: string;
  created_by: string;
  updated_at: number;
}
export interface SharedSkillDetail extends SharedSkill {
  body: string;
  raw: string;
}
export const sharedSkillsApi = {
  catalog: () =>
    request<SharedSkill[]>("/shared-skills", { cache: "no-store" }),
  getSkill: (slug: string) =>
    request<SharedSkillDetail>(`/shared-skills/${encodeURIComponent(slug)}`),
  createSkill: (body: {
    category: string;
    slug: string;
    files: { path: string; content_base64: string }[];
    overwrite: boolean;
  }) =>
    request("/shared-skills", { method: "POST", body: JSON.stringify(body) }),
  importSkill: (body: {
    category: string;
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
    request<Array<{ slug?: string; name: string; kind?: string }>>(
      `/agents/${encodeURIComponent(agentId)}/skills`,
      { cache: "no-store" },
    ),
};
