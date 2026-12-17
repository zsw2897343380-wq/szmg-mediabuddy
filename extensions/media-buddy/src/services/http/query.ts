import type { QueryParams } from "@/shared/types/api";

export function buildQuery(params: QueryParams): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === null || value === undefined) return;
    const text = String(value).trim();
    if (!text) return;
    search.set(key, text);
  });
  const query = search.toString();
  return query ? `?${query}` : "";
}
