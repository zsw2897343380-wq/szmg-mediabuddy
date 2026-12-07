import { requestUpload } from "../request";

export interface ZipImportSummary {
  imported: number;
  skipped: number;
  failed: number;
}

/** Keep the actual archive intact; extraction and storage belong to the server. */
export function uploadSkillArchive<T = ZipImportSummary>(
  path: string,
  file: File,
  options: Record<string, string | boolean> = {},
): Promise<T> {
  const body = new FormData();
  body.append("file", file);
  for (const [key, value] of Object.entries(options))
    body.append(key, String(value));
  return requestUpload<T>(path, body);
}
