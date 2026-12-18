import { request, requestBlob, requestUpload } from "../request";
export type Revision = {
  version_id: string;
  revision: number;
  created_at: number;
  author: string | null;
  origin: string;
  note: string;
};
export type History = {
  name: string;
  text: boolean;
  editable: boolean;
  versions: Revision[];
};
export function revisions(id: string, project?: string) {
  const url = (suffix = "", params: Record<string, string> = {}) =>
    "/library/versions/" +
    encodeURIComponent(id) +
    suffix +
    "?" +
    new URLSearchParams({
      ...params,
      ...(project ? { project_id: project } : {}),
    });
  return {
    confirm: (body: { before: string; after: string; base: string }) =>
      request<Revision>(url("/confirm"), {
        method: "POST",
        body: JSON.stringify(body),
      }),
    history: () => request<History>(url(), { cache: "no-store" }),
    file: (version: string) =>
      requestBlob(url("/file", { version }), { cache: "no-store" }),
    compare: (base: string, other: string) =>
      request<{ diff: string }>(url("/compare", { base, other })),
    save: (body: {
      base: string;
      text?: string;
      restore?: string;
      note?: string;
      origin?: "ai";
    }) =>
      request<Revision>(url(), { method: "POST", body: JSON.stringify(body) }),
    upload: (base: string, file: File) => {
      const form = new FormData();
      form.append("base", base);
      form.append("file", file);
      return requestUpload<Revision>(url("/upload"), form);
    },
  };
}
