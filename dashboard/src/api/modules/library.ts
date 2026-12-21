import { request, requestBlob, requestUpload } from "../request";

export interface LibraryItem {
  id: string;
  parent_id: string | null;
  name: string;
  kind: "file" | "folder";
  mime_type: string;
  size_bytes: number;
  favorite: boolean;
  created_at: number;
  updated_at: number;
  deleted_at?: number | null;
  owner_name: string;
  parent_name: string;
  accessed_at: number | null;
  is_space: boolean;
  can_edit: boolean;
  can_manage: boolean;
  can_share?: boolean;
  can_delete: boolean;
}

export type LibraryView =
  | "mine"
  | "recent"
  | "shared"
  | "favorites"
  | "spaces"
  | "trash";
export type LibraryFileType =
  | "all"
  | "folder"
  | "document"
  | "image"
  | "audio"
  | "video"
  | "other";
export interface LibraryShare {
  source_id: string;
  source_name: string;
  user_id: number;
  username: string;
  display_name: string | null;
  permission: LibraryRole | "admin";
}
export type LibraryRole = "viewer" | "editor";
export interface LibraryGroups {
  groups: { group_id: string; name: string }[];
  grants: {
    group_id: string;
    name: string;
    enabled: boolean;
    permission: LibraryRole;
    source_id: string;
    source_name: string;
  }[];
}
export interface LibraryLink {
  permission: LibraryRole;
  expires_at: number;
}
export interface LibraryInvite extends LibraryLink {
  name: string;
  kind: "file" | "folder";
  is_space: boolean;
  inviter: string;
}
export interface LibraryUsage {
  used_bytes: number;
  file_count: number;
  folder_count: number;
}
export interface LibraryArtifact {
  path: string;
  name: string;
  is_dir: boolean;
  size_bytes: number;
}

export interface LibraryListing {
  items: LibraryItem[];
  total: number;
  current_folder?: LibraryItem | null;
  breadcrumbs: { id: string; name: string }[];
  can_write: boolean;
}

const itemPath = (id: string) => "/library/items/" + encodeURIComponent(id);

export const libraryApi = {
  groups(id: string, signal?: AbortSignal) {
    return request<LibraryGroups>(itemPath(id) + "/groups", {
      signal,
      cache: "no-store",
    });
  },
  changeGroup(id: string, group: string, permission: LibraryRole | null) {
    return request<LibraryGroups>(
      itemPath(id) + "/groups/" + encodeURIComponent(group),
      { method: "PUT", body: JSON.stringify({ permission }) },
    );
  },
  linkStatus(id: string, signal?: AbortSignal) {
    return request<LibraryLink | null>(itemPath(id) + "/invitation", {
      signal,
      cache: "no-store",
    });
  },
  createLink(id: string, permission: LibraryRole, days: number) {
    return request<LibraryLink & { token: string }>(
      itemPath(id) + "/invitation",
      { method: "PUT", body: JSON.stringify({ permission, days }) },
    );
  },
  revokeLink(id: string) {
    return request<void>(itemPath(id) + "/invitation", { method: "DELETE" });
  },
  previewLink(id: string, token: string, signal: AbortSignal) {
    return request<LibraryInvite>(itemPath(id) + "/invitation/preview", {
      method: "POST",
      signal,
      body: JSON.stringify({ token }),
    });
  },
  acceptLink(id: string, token: string) {
    return request<LibraryInvite & { item: LibraryItem }>(
      itemPath(id) + "/invitation/accept",
      { method: "POST", body: JSON.stringify({ token }) },
    );
  },
  artifacts(agentId: string, path: string, signal?: AbortSignal) {
    const query = new URLSearchParams({ agent_id: agentId, path });
    return request<{ path: string; items: LibraryArtifact[] }>(
      `/library/artifacts?${query}`,
      { signal },
    );
  },
  importArtifact(agent_id: string, path: string, parent_id: string | null) {
    return request<LibraryItem>("/library/import", {
      method: "POST",
      body: JSON.stringify({ agent_id, path, parent_id }),
    });
  },
  list(
    options: {
      parent_id?: string | null;
      q?: string;
      favorite?: boolean;
      view?: LibraryView;
      file_type?: LibraryFileType;
      sort?: "name" | "updated" | "accessed";
      limit?: number;
      offset?: number;
    },
    signal?: AbortSignal,
  ) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(options)) {
      if (value !== undefined && value !== null && value !== "")
        query.set(key, String(value));
    }
    return request<LibraryListing>(`/library/items?${query}`, { signal });
  },
  usage(signal?: AbortSignal) {
    return request<LibraryUsage>("/library/usage", { signal });
  },
  createSpace(name: string) {
    return request<LibraryItem>("/library/spaces", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
  },
  visit(id: string) {
    return request<void>(`/library/items/${encodeURIComponent(id)}/visit`, {
      method: "POST",
    });
  },
  move(id: string, parent_id: string | null) {
    return request<LibraryItem>(
      `/library/items/${encodeURIComponent(id)}/move`,
      {
        method: "POST",
        body: JSON.stringify({ parent_id }),
      },
    );
  },
  candidates: (id: string, signal: AbortSignal) =>
    request<{ username: string; display_name: string | null }[]>(
      `/library/items/${encodeURIComponent(id)}/shares/candidates`,
      { signal, cache: "no-store" },
    ),
  shares(id: string, signal?: AbortSignal) {
    return request<LibraryShare[]>(
      `/library/items/${encodeURIComponent(id)}/shares`,
      { signal },
    );
  },
  share(id: string, username: string, permission: LibraryShare["permission"]) {
    return request<LibraryShare[]>(
      `/library/items/${encodeURIComponent(id)}/shares`,
      {
        method: "PUT",
        body: JSON.stringify({ username, permission }),
      },
    );
  },
  unshare(id: string, userId: number) {
    return request<void>(
      `/library/items/${encodeURIComponent(id)}/shares/${userId}`,
      { method: "DELETE" },
    );
  },
  createDocument(
    name: string,
    parent_id: string | null,
    extension: "docx" | "xlsx" | "pptx",
  ) {
    return request<LibraryItem>("/library/documents", {
      method: "POST",
      body: JSON.stringify({ name, parent_id, extension }),
    });
  },
  createFolder(name: string, parent_id: string | null) {
    return request<LibraryItem>("/library/folders", {
      method: "POST",
      body: JSON.stringify({ name, parent_id }),
    });
  },
  upload(
    file: File,
    parentId: string | null,
    onProgress?: (percent: number) => void,
  ) {
    const body = new FormData();
    body.append("file", file);
    if (parentId) body.append("parent_id", parentId);
    return requestUpload<LibraryItem>("/library/files", body, {}, onProgress);
  },
  update(id: string, changes: { name?: string; favorite?: boolean }) {
    return request<LibraryItem>(`/library/items/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    });
  },
  restore(id: string) {
    return request<LibraryItem>(
      `/library/items/${encodeURIComponent(id)}/restore`,
      {
        method: "POST",
      },
    );
  },
  purge(id: string) {
    return request<void>(`/library/trash/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },
  remove(id: string) {
    return request<void>(`/library/items/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },
  file(
    id: string,
    disposition: "inline" | "attachment" = "inline",
    signal?: AbortSignal,
    onProgress?: (loaded: number, total: number) => void,
  ) {
    return requestBlob(
      `/library/items/${encodeURIComponent(
        id,
      )}/file?disposition=${disposition}`,
      { signal },
      onProgress,
    );
  },
};

export interface Filing {
  version_id: string;
  parent: string | null;
  target: string | null;
  summary: string;
  tags: string;
  topic: string;
  acknowledge: boolean;
  folders: { id: string; name: string; shared: boolean; conflict: boolean }[];
  matched: string;
  shared: boolean;
  duplicates: string[];
}
export const filingApi = {
  preview: (id: string) =>
    request<Filing>("/library/organize/" + encodeURIComponent(id), {
      cache: "no-store",
    }),
  apply: (
    id: string,
    { version_id, parent, target, summary, tags, topic, acknowledge }: Filing,
  ) =>
    request<void>("/library/organize/" + encodeURIComponent(id), {
      method: "POST",
      body: JSON.stringify({
        version_id,
        parent,
        target,
        summary,
        tags,
        topic,
        acknowledge,
      }),
    }),
};

export interface ImportResult {
  conflict: boolean;
  digest: string;
  duplicates: string[];
  item_id?: string | null;
}
export function importTreeFile(
  file: File,
  parent: string | null,
  commit: boolean,
) {
  const data = new FormData();
  data.append("file", file);
  data.append("path", file.webkitRelativePath);
  data.append("commit", String(commit));
  if (parent) data.append("parent", parent);
  return requestUpload<ImportResult>("/library/organize/import/tree", data);
}
