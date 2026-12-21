import { request, requestBlob, requestUpload } from "../request";
import type { ProjectMember } from "./projects";

export interface Anchor {
  start: number;
  end: number;
  exact: string;
  style: "highlight" | "underline";
  color: "yellow" | "green" | "red" | "blue";
}
export interface CommentRow {
  anchor?: Anchor | null;
  comment_id: string;
  parent_id: string | null;
  author: string;
  created_at: number;
  body: string;
  mentions: string[];
  filename: string | null;
  paragraph: number | null;
  excerpt: string;
  resolved_by: string | null;
  can_resolve: boolean;
}
export interface DiscussionState {
  comments: CommentRow[];
  members: ProjectMember[];
  writable: boolean;
  paragraphs: string[];
  text: string;
}
export type Topic = "project" | "plan" | "version";
export function discussions(project: string, kind: Topic, target: string) {
  const base =
    "/projects/" +
    encodeURIComponent(project) +
    "/discussions/" +
    kind +
    "/" +
    encodeURIComponent(target);
  return {
    list: (signal: AbortSignal) =>
      request<DiscussionState>(base, { signal, cache: "no-store" }),
    post: (
      body: string,
      mentions: number[],
      file?: File,
      parent?: string,
      paragraph?: number,
      anchor?: Anchor,
    ) => {
      const form = new FormData();
      form.append("body", body);
      for (const id of mentions) form.append("mentions", String(id));
      if (file) form.append("file", file);
      if (parent) form.append("parent", parent);
      if (anchor) form.append("anchor", JSON.stringify(anchor));
      if (paragraph) form.append("paragraph", String(paragraph));
      return requestUpload<void>(base, form);
    },
    resolve: (id: string, resolved: boolean) =>
      request<void>(base + "/" + encodeURIComponent(id), {
        method: "PATCH",
        body: JSON.stringify({ resolved }),
      }),
    attachment: (id: string) =>
      requestBlob(base + "/" + encodeURIComponent(id) + "/attachment", {
        cache: "no-store",
      }),
  };
}

export interface Preview {
  comment_id: string;
  plan_id: string | null;
  plan_title: string | null;
  asset_id: string | null;
  version_id: string | null;
  filename: string | null;
  revision: number | null;
  paragraph: number | null;
  resolved_by: string | null;
  total: number;
  author: string;
  created_at: number;
  preview: string;
  attachment: string | null;
}
export const commentPreviews = (project: string, signal: AbortSignal) =>
  request<Preview[]>(
    "/projects/" + encodeURIComponent(project) + "/discussions",
    { signal, cache: "no-store" },
  );
