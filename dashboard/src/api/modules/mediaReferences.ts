import { getAuthToken, request } from "../request";
import type { ReferenceKind } from "../../utils/referenceCatalog";

export interface MediaSnapshot {
  kind: ReferenceKind;
  sourceId?: string;
  version?: string;
  pinnedVersion?: string;
  revisionId?: string;
  paragraph?: number;
  offset?: number;
  title: string;
  fields: Record<string, string>;
}

export function claimMediaReference(id: string, signal: AbortSignal) {
  const proof = sessionStorage.getItem("mediabuddy.reference." + id);
  if (!proof) throw new Error("Missing reference proof");
  return request<MediaSnapshot>(
    "/media-buddy/references/" + encodeURIComponent(id),
    {
      method: "POST",
      signal,
      headers: { "X-Media-Proof": proof },
      cache: "no-store",
    },
  );
}

export async function prepareMediaSession() {
  const key = "mediabuddy.session-grant";
  sessionStorage.removeItem(key);
  if (!getAuthToken()) return;
  const { grant } = await request<{ grant: string | null }>(
    "/media-buddy/session-grant",
    { method: "POST", cache: "no-store" },
  );
  if (grant) sessionStorage.setItem(key, grant);
}
