import { request, requestUpload } from "../request";
import type { AgentRuntimeApiFields } from "../../utils/agentRuntimeConfig";

export interface PublishedExpert {
  id: string;
  slug: string;
  name: string;
  description: string;
  created_by: string;
  creator_username: string | null;
  source_agent_id: string | null;
  icon_name: string | null;
  icon_url?: string | null;
  color: string | null;
  skill_count?: number;
  created_at: string;
  updated_at: string;
  primary_category?: string;
  category?: string;
  published?: boolean;
  builtin_template_id?: string | null;
  welcome_message?: { zh?: string; en?: string };
  quick_prompts?: {
    title?: { zh?: string; en?: string };
    description?: { zh?: string; en?: string };
    prompt?: { zh?: string; en?: string };
    color?: string;
    icon_name?: string | null;
  }[];
}

export interface ExpertListingBody {
  primary_category: string;
  category: string;
  published: boolean;
}

export type ManagedExpert = PublishedExpert & ExpertListingBody;

export interface BuiltinExpertCandidate extends ExpertListingBody {
  template_id: string;
  name: string;
  description: string;
  listing_id: string | null;
}

export interface PublishExpertBody extends Partial<ExpertListingBody> {
  name: string;
  description?: string;
  slug?: string;
  welcome_message?: { zh?: string; en?: string };
}

export type RefreshPublishedExpertBody = PublishExpertBody;

export interface InstallPublishedExpertBody extends AgentRuntimeApiFields {
  name: string;
  description?: string;
  providers?: string[];
  default_model?: string;
  backend?: Record<string, unknown>;
  skill_package_ids?: string[];
  knowledge_base_ids?: string[];
  mcp_servers?: string[];
  color?: string;
  welcome_message?: string;
  compaction?: {
    enabled?: boolean | null;
    trigger_fraction?: number | null;
    keep_fraction?: number | null;
    trim_tokens?: number | null;
  } | null;
  enable_trajectory?: boolean;
  file_overrides?: { name: string; content: string }[];
  omit_files?: string[];
  hub_skills?: {
    skill_name: string;
    display_name?: string;
    icon_url?: string;
    label?: { zh?: string; en?: string };
    summary?: { zh?: string; en?: string };
  }[];
  copy_skills?: { agent_id: string; slug: string }[];
  visibility?: "owner" | "all" | "groups";
  group_ids?: string[];
  quick_prompts?: {
    title: { zh?: string; en?: string };
    description: { zh?: string; en?: string };
    prompt: { zh?: string; en?: string };
    color?: string;
    icon_name?: string | null;
  }[];
}

export interface InstalledPublishedExpert {
  agent_id: string;
  name: string;
  description: string | null;
  state: string;
  published_expert_id: string;
  bootstrap_pending: boolean;
  hub_skill_errors?: string[];
  copy_skill_errors?: string[];
}

const publishedPath = (expertId: string) =>
  `/experts/published/${encodeURIComponent(expertId)}`;

export const publishedExpertsApi = {
  compose: (
    values: ExpertListingBody &
      Pick<
        InstallPublishedExpertBody,
        | "name"
        | "description"
        | "welcome_message"
        | "quick_prompts"
        | "color"
        | "hub_skills"
        | "copy_skills"
      > & {
        file_overrides: { name: string; content: string }[];
        icon_url?: string;
      },
  ) =>
    request<ManagedExpert>("/experts/management/compose", {
      method: "POST",
      body: JSON.stringify(values),
    }),
  create: (
    values: ExpertListingBody & {
      name: string;
      description: string;
      prompt: string;
    },
    file: File | null,
  ) => {
    const body = new FormData();
    for (const [key, value] of Object.entries(values))
      body.append(key, String(value));
    if (file) body.append("file", file);
    return requestUpload<ManagedExpert>("/experts/management/listings", body);
  },
  uploadAvatar: (id: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    return requestUpload<ManagedExpert>(
      `/experts/management/listings/${encodeURIComponent(id)}/avatar`,
      body,
    );
  },
  management: () => request<ManagedExpert[]>("/experts/management/listings"),
  builtins: () =>
    request<BuiltinExpertCandidate[]>("/experts/management/builtins"),
  editableFiles: (id: string) =>
    request<{ name: string; content: string }[]>(
      `/experts/management/listings/${encodeURIComponent(id)}/files`,
      { cache: "no-store" },
    ),
  updateListing: (
    id: string,
    body: ExpertListingBody & {
      name?: string;
      description?: string;
      file_contents?: { name: string; content: string }[];
    },
  ) =>
    request<ManagedExpert>(
      `/experts/management/listings/${encodeURIComponent(id)}`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
    ),
  publishBuiltin: (id: string, body: ExpertListingBody) =>
    request<ManagedExpert>(
      `/experts/management/builtins/${encodeURIComponent(id)}`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  list: () => request<PublishedExpert[]>("/experts/published"),

  get: (expertId: string) =>
    request<
      PublishedExpert & { file_contents?: { name: string; content: string }[] }
    >(publishedPath(expertId)),

  publish: (agentId: string, body: PublishExpertBody) =>
    request<PublishedExpert>(
      `/agents/${encodeURIComponent(agentId)}/publish-expert`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),

  refresh: (expertId: string, body?: RefreshPublishedExpertBody) =>
    request<PublishedExpert>(`${publishedPath(expertId)}/refresh`, {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
    }),

  unpublish: (expertId: string) =>
    request<void>(publishedPath(expertId), { method: "DELETE" }),

  install: (expertId: string, body: InstallPublishedExpertBody) =>
    request<InstalledPublishedExpert>(`${publishedPath(expertId)}/install`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
