import { request } from "../request";

export interface DraftReceipt {
  kind: "library_draft";
  id: string;
  name: string;
  project_id: string | null;
  folder: string;
  source_count: number;
}
export interface DraftProject {
  id: string;
  name: string;
  can_save: boolean;
}
export interface DraftDetails {
  version_id: string;
  offset: number;
  next_offset: number | null;
  total: number;
  paragraph: number;
  title: string;
  content: string;
  truncated: boolean;
  thread_id?: string | null;
  agent_id?: string | null;
  sources: {
    title: string;
    kind: string;
    version_id?: string;
    source_id?: string;
    paragraph?: number;
    offset?: number;
  }[];
}
export const draftsApi = {
  projects: () => request<DraftProject[]>("/library/drafts/projects"),
  save: (body: {
    title: string;
    format: "md" | "txt" | "docx";
    folder: string;
    project_id?: string;
    new_project?: string;
    content: string;
    thread_id?: string;
    message_id?: string;
    copy_on_conflict: boolean;
  }) =>
    request<DraftReceipt>("/library/drafts", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  read: ({ id, project_id }: DraftReceipt) =>
    request<DraftDetails>(
      "/library/drafts/" +
        encodeURIComponent(id) +
        (project_id ? "?project_id=" + encodeURIComponent(project_id) : ""),
    ),
};

export interface Passage {
  match: string;
  id: string;
  name: string;
  project_id: string | null;
  version_id: string;
  revision: number;
  author: string;
  updated_at: number;
  snippet: string;
  paragraph: number;
  offset: number;
  source_id: string;
  score: number;
  passage_start: number;
}
export function passages(params: URLSearchParams) {
  return request<Passage[]>("/library/search?" + params, { cache: "no-store" });
}
export function readPassage(
  id: string,
  project: string | null,
  version: string,
  offset: number,
  limit = 4000,
) {
  const params = new URLSearchParams({
    offset: String(offset),
    limit: String(limit),
    ...(project ? { project_id: project } : {}),
    ...(version ? { version_id: version } : {}),
  });
  return request<DraftDetails>(
    "/library/drafts/" + encodeURIComponent(id) + "?" + params,
    { cache: "no-store" },
  );
}
