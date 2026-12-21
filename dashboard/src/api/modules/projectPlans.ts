import { request } from "../request";

export type PlanStatus = "todo" | "in_progress" | "done";
export interface ProjectPlanContent {
  title: string;
  description: string;
  status: PlanStatus;
  due_date: string | null;
  assignee_id?: number | null;
}
export interface ProjectPlan extends ProjectPlanContent {
  id: string;
  project_id: string;
  creator_user_id: number | null;
  creator_name: string;
  version: number;
  can_edit: boolean;
  created_at: number;
  updated_at: number;
}
export interface ProjectActivity {
  id: string;
  plan_id: string;
  actor_name: string;
  action: "created" | "updated" | "deleted";
  title: string;
  status: PlanStatus;
  created_at: number;
}
export interface ProjectPage<T> {
  items: T[];
  total: number;
}
const base = (id: string) => `/projects/${encodeURIComponent(id)}`;

export interface PlanChangeRef {
  project_id: string;
  change_id: string;
}
export interface PlanPreview extends PlanChangeRef {
  project_name: string;
  before: ProjectPlan | null;
  after: ProjectPlanContent;
  stale: boolean;
}
const changePath = (ref: PlanChangeRef) =>
  base(ref.project_id) + "/plan-changes/" + encodeURIComponent(ref.change_id);
export const projectPlansApi = {
  preview: (ref: PlanChangeRef, signal: AbortSignal) =>
    request<PlanPreview>(changePath(ref), { signal, cache: "no-store" }),
  confirm: (ref: PlanChangeRef) =>
    request<ProjectPlan>(changePath(ref) + "/confirm", { method: "POST" }),
  cancel: (ref: PlanChangeRef) =>
    request<void>(changePath(ref), { method: "DELETE" }),
  list(
    id: string,
    status: PlanStatus | "",
    page: number,
    signal?: AbortSignal,
  ) {
    const query = new URLSearchParams({
      limit: "30",
      offset: String((page - 1) * 30),
    });
    if (status) query.set("status", status);
    return request<ProjectPage<ProjectPlan>>(`${base(id)}/plans?${query}`, {
      signal,
    });
  },
  activities(id: string, page: number, signal?: AbortSignal) {
    return request<ProjectPage<ProjectActivity>>(
      `${base(id)}/activities?limit=30&offset=${(page - 1) * 30}`,
      { signal },
    );
  },
  create(id: string, content: ProjectPlanContent) {
    return request<ProjectPlan>(`${base(id)}/plans`, {
      method: "POST",
      body: JSON.stringify(content),
    });
  },
  update(id: string, plan: ProjectPlan, content: ProjectPlanContent) {
    return request<ProjectPlan>(
      `${base(id)}/plans/${encodeURIComponent(plan.id)}`,
      {
        method: "PUT",
        body: JSON.stringify({ ...content, version: plan.version }),
      },
    );
  },
  remove(id: string, plan: ProjectPlan) {
    return request<void>(
      `${base(id)}/plans/${encodeURIComponent(plan.id)}?version=${
        plan.version
      }`,
      {
        method: "DELETE",
      },
    );
  },
};
