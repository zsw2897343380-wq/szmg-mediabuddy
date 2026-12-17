export interface ReferenceSnapshot {
  kind: "hotspot" | "news";
  title: string;
  fields: Record<string, string>;
}

export function referenceFields(fields: Record<string, unknown>) {
  const result: Record<string, string> = {};
  for (const [label, value] of Object.entries(fields)) {
    if (
      value == null ||
      value === "" ||
      (Array.isArray(value) && !value.length)
    )
      continue;
    const text =
      typeof value === "object" ? JSON.stringify(value) : String(value);
    if (text.trim() && text !== "{}") result[label] = text.trim();
  }
  return result;
}

export function chatHome() {
  const mode = new URLSearchParams(window.location.search).get("chat");
  const embedded = mode === "embedded" || (!mode && window.innerWidth < 900);
  return embedded ? "/embed/dyxz/" : "/chat";
}

export async function stageReference(
  snapshot: ReferenceSnapshot,
  signal: AbortSignal,
) {
  const response = await fetch("/extensions/media-buddy/references", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(snapshot),
    signal,
    cache: "no-store",
  });
  if (response.status === 413) throw new Error("资料超过 128 KB，无法完整转入");
  if (!response.ok) throw new Error("转入失败，请重试");
  const { id, proof } = await response.json();
  signal.throwIfAborted();
  if (typeof id !== "string" || typeof proof !== "string")
    throw new Error("转入失败，请重试");
  sessionStorage.setItem("mediabuddy.reference." + id, proof);
  return chatHome() + "#" + new URLSearchParams({ "media-reference": id });
}
