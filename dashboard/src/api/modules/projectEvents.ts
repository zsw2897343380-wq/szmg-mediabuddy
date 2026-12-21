import { request } from "../request";
import type { ProjectPlan } from "./projectPlans";

export type EventView = "all" | "unread" | "mine" | "audit";
export const categories = [
  "plan",
  "member",
  "file",
  "config",
  "task",
  "review",
  "comment",
] as const;
export interface ProjectEvent {
  event_id: string;
  category: (typeof categories)[number];
  actor: string;
  action: string;
  label: string;
  target: string;
  created_at: number;
  unread: boolean;
  direct: boolean;
  comment_id: string | null;
  plan_id: string | null;
  version_id: string | null;
  filename: string | null;
  asset_kind: string | null;
  plan_title: string | null;
}
export interface ProjectFeed {
  items: ProjectEvent[];
  total: number;
  unread: number;
  can_audit: boolean;
}
const base = (project: string) => "/projects/" + encodeURIComponent(project);
export const eventPageSize = 8;
export const projectEvents = {
  list(
    project: string,
    view: EventView,
    category: string,
    page: number,
    signal: AbortSignal,
  ) {
    const query = new URLSearchParams({
      view,
      category,
      offset: String((page - 1) * eventPageSize),
      limit: String(eventPageSize),
    });
    return request<ProjectFeed>(base(project) + "/events?" + query, {
      signal,
      cache: "no-store",
    });
  },
  read(project: string, event_id?: string) {
    return request<void>(base(project) + "/events/read", {
      method: "POST",
      body: JSON.stringify({ event_id }),
    });
  },
  plan(project: string, id: string, signal: AbortSignal) {
    return request<ProjectPlan>(
      base(project) + "/plans/" + encodeURIComponent(id),
      { signal, cache: "no-store" },
    );
  },
};
