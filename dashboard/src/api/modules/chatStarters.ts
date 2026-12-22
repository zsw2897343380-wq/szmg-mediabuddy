import { request } from "../request";
import { getApiUrl } from "../config";

export interface StarterTemplate {
  id: string;
  title: string;
  title_en: string;
  prompt: string;
  prompt_en: string;
}
export interface StarterCapsule {
  id: string;
  name: string;
  name_en: string;
  icon: string;
  enabled: boolean;
  h5_url?: string;
  h5_group_visible?: boolean;
  h5_list_ids?: string[];
  h5_allowlist?: string[];
  templates: StarterTemplate[];
  system_prompt?: string;
  icon_svg?: string;
  expert_id?: string;
  skill_slugs?: string[];
}
export interface StarterMode {
  id: string;
  name: string;
  name_en: string;
  icon: string;
  enabled: boolean;
  default_capsule_id: string;
  capsules: StarterCapsule[];
}
export interface StarterConfig {
  title: string;
  title_en: string;
  subtitle: string;
  subtitle_en: string;
  modes: StarterMode[];
}
export interface StarterState {
  revision: number;
  published_at: string | null;
  draft: StarterConfig;
  published: StarterConfig;
}
export interface StarterResourceOption {
  id: string;
  name: string;
  category: string;
}
export interface StarterBindingOptions {
  users: { username: string; display_name: string | null }[];
  experts: StarterResourceOption[];
  skills: StarterResourceOption[];
}
export const chatStartersApi = {
  resources: () =>
    request<StarterBindingOptions>("/admin/chat-starters/resources"),
  uploadIcon: (svg: string) =>
    request<{ svg: string }>("/admin/chat-starters/icon", {
      method: "POST",
      body: JSON.stringify({ svg }),
    }),
  // Public welcome data must not be cancelled when native login rotates the
  // embedded session. No identity or private configuration travels here.
  published: async (surface?: "h5"): Promise<StarterConfig> => {
    const response = await fetch(
      getApiUrl(
        surface === "h5" ? "/chat-starters?surface=h5" : "/chat-starters",
      ),
      {
        cache: "no-store",
        credentials: "omit",
      },
    );
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    return response.json();
  },
  h5: () => request<StarterConfig>("/chat-starters/h5", { cache: "no-store" }),
  management: () =>
    request<StarterState>("/admin/chat-starters", { cache: "no-store" }),
  defaults: () => request<StarterConfig>("/admin/chat-starters/defaults"),
  save: (config: StarterConfig, revision: number, publish: boolean) =>
    request<StarterState>(
      `/admin/chat-starters/${publish ? "publish" : "draft"}`,
      {
        method: publish ? "POST" : "PUT",
        body: JSON.stringify({ config, revision }),
      },
    ),
};
