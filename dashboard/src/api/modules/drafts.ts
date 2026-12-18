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
  title: string;
  content: string;
  truncated: boolean;
  thread_id?: string | null;
  agent_id?: string | null;
  sources: { title: string; kind: string }[];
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
