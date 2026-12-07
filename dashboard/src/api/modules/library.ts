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
}

export interface LibraryListing {
  items: LibraryItem[];
  total: number;
  breadcrumbs: { id: string; name: string }[];
}

export const libraryApi = {
  list(
    options: {
      parent_id?: string | null;
      q?: string;
      favorite?: boolean;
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
