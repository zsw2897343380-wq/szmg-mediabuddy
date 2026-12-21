import { request, requestBlob, requestUpload } from "../request";
import type { LibraryItem } from "./library";

export type ProjectLibraryItem = Pick<
  LibraryItem,
  "id" | "name" | "kind" | "size_bytes" | "mime_type" | "updated_at"
> & { project_owned?: boolean };

const root = (projectId: string) =>
  "/projects/" + encodeURIComponent(projectId) + "/library";
const item = (projectId: string, itemId: string) =>
  root(projectId) + "/" + encodeURIComponent(itemId);

export type AssetFolder = {
  id: string;
  name: string;
  parent_id: string | null;
};
const assets = (pid: string) =>
  "/projects/" + encodeURIComponent(pid) + "/assets";
export const projectLibraryApi = {
  folders: (pid: string) =>
    request<AssetFolder[]>(assets(pid) + "/folders", { cache: "no-store" }),
  place: (pid: string, name: string, parent_id: string | null, id?: string) =>
    request<void>(
      assets(pid) + (id ? "/" + encodeURIComponent(id) : "/folders"),
      {
        method: id ? "PATCH" : "POST",
        body: JSON.stringify({ name, parent_id }),
      },
    ),
  remove: (pid: string, id: string) =>
    request<void>(assets(pid) + "/" + encodeURIComponent(id), {
      method: "DELETE",
    }),
  upload: (pid: string, file: File, parent?: string) => {
    const data = new FormData();
    data.append("file", file);
    if (parent) data.append("parent_id", parent);
    return requestUpload<void>(assets(pid) + "/upload", data);
  },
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
