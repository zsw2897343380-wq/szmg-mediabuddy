import { request, requestBlob, requestUpload } from "../request";
export interface Audience {
  whitelist_id: string;
  name: string;
  enabled: boolean;
  revision: number;
  total: number;
  draft: string[];
  published: string[];
}
export interface ListMember {
  member_id: string;
  mobile: string;
  name: string;
  department: string;
  remark: string;
}
const root = "/admin/chat-starters/lists";
const url = (id: string) => root + "/" + encodeURIComponent(id);
export type ImportMode = "add" | "replace" | "remove";
export interface AudienceJob {
  import_id: string;
  operation: ImportMode;
  status: string;
  progress: number;
  created_at: number;
  revision: number;
  summary: Record<string, number>;
}
const jobs = (id: string) => url(id) + "/imports";
export const listsApi = {
  template: () => requestBlob(root + "/template"),
  history: (id: string, signal?: AbortSignal) =>
    request<AudienceJob[]>(jobs(id), { signal, cache: "no-store" }),
  upload: (
    id: string,
    file: File,
    mode: ImportMode,
    progress: (n: number) => void,
  ) => {
    const data = new FormData();
    data.append("file", file);
    return requestUpload<string>(
      jobs(id) + "?operation=" + mode,
      data,
      {},
      progress,
    );
  },
  confirm: (id: string, jid: string) =>
    request<string>(jobs(id) + "/" + encodeURIComponent(jid) + "/confirm", {
      method: "POST",
    }),
  discard: (id: string, jid: string) =>
    request<void>(jobs(id) + "/" + encodeURIComponent(jid), {
      method: "DELETE",
    }),
  report: (id: string, jid: string) =>
    requestBlob(jobs(id) + "/" + encodeURIComponent(jid) + "/errors"),
  all: () => request<Audience[]>(root, { cache: "no-store" }),
  create: (name: string) =>
    request<string>(root, { method: "POST", body: JSON.stringify({ name }) }),
  edit: (a: Audience, name: string, enabled: boolean) =>
    request<void>(url(a.whitelist_id), {
      method: "PUT",
      body: JSON.stringify({ name, enabled, revision: a.revision }),
    }),
  remove: (a: Audience) =>
    request<void>(url(a.whitelist_id) + "?revision=" + a.revision, {
      method: "DELETE",
    }),
  page: (id: string, q: string, page: number, signal: AbortSignal) =>
    request<{ items: ListMember[]; total: number }>(
      url(id) +
        "/members/search?" +
        new URLSearchParams({ offset: String((page - 1) * 30) }),
      {
        method: "POST",
        body: JSON.stringify({ q }),
        signal,
        cache: "no-store",
      },
    ),
  member: (
    a: Audience,
    mid: string | undefined,
    fields?: Omit<ListMember, "member_id">,
  ) =>
    request<void>(
      url(a.whitelist_id) +
        "/members" +
        (mid ? "/" + encodeURIComponent(mid) : "") +
        "?revision=" +
        a.revision,
      {
        method: !fields ? "DELETE" : mid ? "PUT" : "POST",
        body: fields ? JSON.stringify(fields) : undefined,
      },
    ),
};
