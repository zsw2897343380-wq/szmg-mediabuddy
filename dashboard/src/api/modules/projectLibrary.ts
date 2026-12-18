import { request, requestBlob } from "../request";
import type { LibraryItem } from "./library";

export type ProjectLibraryItem = Pick<
  LibraryItem,
  "id" | "name" | "kind" | "size_bytes" | "mime_type" | "updated_at"
> & { project_owned?: boolean };

const root = (projectId: string) =>
  "/projects/" + encodeURIComponent(projectId) + "/library";
const item = (projectId: string, itemId: string) =>
  root(projectId) + "/" + encodeURIComponent(itemId);

export const projectLibraryApi = {
  list: (projectId: string, parentId?: string, signal?: AbortSignal) =>
    request<{ items: ProjectLibraryItem[]; can_manage: boolean }>(
      root(projectId) +
        (parentId ? "?" + new URLSearchParams({ parent_id: parentId }) : ""),
      { signal, cache: "no-store" },
    ),
  submit: (projectId: string, itemId: string) =>
    request<void>(item(projectId, itemId) + "/submit", { method: "POST" }),
  bind: (projectId: string, itemId: string) =>
    request<void>(item(projectId, itemId), { method: "PUT" }),
  unbind: (projectId: string, itemId: string) =>
    request<void>(item(projectId, itemId), { method: "DELETE" }),
  download: (projectId: string, itemId: string) =>
    requestBlob(item(projectId, itemId) + "/download", { cache: "no-store" }),
  reference: (projectId: string, itemId: string, signal?: AbortSignal) =>
    request<{ title: string; content: string; truncated: boolean }>(
      item(projectId, itemId) + "/reference",
      { signal, cache: "no-store" },
    ),
};
