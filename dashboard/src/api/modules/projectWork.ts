import { request } from "../request";
import type { ProjectMember } from "./projects";
export type ReviewAction = "submit" | "return" | "final" | "withdraw";
export interface ReviewTarget {
  asset_id: string;
  version_id: string;
  reviewer: number;
}
export interface ReviewEvent extends ReviewTarget {
  action: ReviewAction;
  name: string;
  number: number;
  submitter: number;
  revision: number;
  actor: string;
  details: string;
  created_at: number;
}
export interface TaskState {
  reviews: ReviewEvent[];
  files: { id: string; name: string }[];
  reviewers: number[];
  can_review: boolean;
  can_withdraw: boolean;
  revision: number;
  author: number;
  lead: number | null;
  collaborators: number[];
  members: ProjectMember[];
  can_assign: boolean;
  can_edit: boolean;
  can_leave: boolean;
  brief: string;
  events: {
    revision: number;
    actor: string;
    action: string;
    details: string;
    created_at: number;
  }[];
}
export const workPath = (pid: string, tid: string) =>
  "/projects/" +
  encodeURIComponent(pid) +
  "/tasks/" +
  encodeURIComponent(tid) +
  "/work";
export const taskWorkApi = {
  review: (
    pid: string,
    tid: string,
    body: ReviewTarget & {
      revision: number;
      action: ReviewAction;
      note: string;
    },
  ) =>
    request<void>(workPath(pid, tid) + "/review", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  get: (pid: string, tid: string) =>
    request<TaskState>(workPath(pid, tid), { cache: "no-store" }),
  change: (
    pid: string,
    tid: string,
    body: {
      revision: number;
      action: "assign" | "leave" | "brief";
      note?: string;
      lead?: number | null;
      collaborators?: number[];
    },
  ) =>
    request<void>(workPath(pid, tid), {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
