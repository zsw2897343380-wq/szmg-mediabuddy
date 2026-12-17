import { request } from "../request";

export interface MediaSnapshot {
  kind: "hotspot" | "news";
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
