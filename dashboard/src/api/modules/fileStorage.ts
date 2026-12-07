import { request, requestBlob, requestUpload } from "../request";

export type StorageMode = "local" | "s3" | "minio" | "cos" | "oss";
export interface StorageProfileInput {
  name: string;
  mode: StorageMode;
  endpoint: string;
  bucket: string;
  region: string;
  prefix: string;
  path_style: boolean;
  access_key?: string;
  secret_key?: string;
  session_token?: string;
}
export interface StorageProfile
  extends Omit<
    StorageProfileInput,
    "access_key" | "secret_key" | "session_token"
  > {
  id: string;
  has_credentials: boolean;
}
export interface StoredFile {
  id: string;
  owner_user_id: number;
  config_id: string;
  object_key: string;
  name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  source: string;
  created_at: number;
}
const configPath = (id: string) =>
  `/file-storage/configs/${encodeURIComponent(id)}`;
export const fileStorageApi = {
  configs: () =>
    request<{ active_id: string; items: StorageProfile[] }>(
      "/file-storage/configs",
    ),
  create: (body: StorageProfileInput) =>
    request<{ id: string }>("/file-storage/configs", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  activate: (id: string) =>
    request<void>(`${configPath(id)}/activate`, { method: "POST" }),
  credentials: (
    id: string,
    body: { access_key: string; secret_key: string; session_token: string },
  ) =>
    request<void>(`${configPath(id)}/credentials`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  probe: (id: string) =>
    request<void>(`${configPath(id)}/probe`, { method: "POST" }),
  remove: (id: string) => request<void>(configPath(id), { method: "DELETE" }),
  environment: () =>
    request<void>("/file-storage/environment", { method: "POST" }),
  files(
    q: string,
    configId: string | undefined,
    page: number,
    signal?: AbortSignal,
  ) {
    const query = new URLSearchParams({
      q,
      limit: "50",
      offset: String((page - 1) * 50),
    });
    if (configId) query.set("config_id", configId);
    return request<{ items: StoredFile[]; total: number }>(
      `/file-storage/files?${query}`,
      { signal },
    );
  },
  upload(file: File, progress?: (percent: number) => void) {
    const body = new FormData();
    body.append("file", file);
    return requestUpload<StoredFile>("/file-storage/files", body, {}, progress);
  },
  download: (
    id: string,
    signal?: AbortSignal,
    progress?: (loaded: number, total: number) => void,
  ) =>
    requestBlob(
      `/file-storage/files/${encodeURIComponent(id)}/download`,
      { signal },
      progress,
    ),
};
