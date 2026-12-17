export interface ReferenceSnapshot {
  kind: "hotspot" | "news" | "review" | "dubbing";
  sourceId?: string;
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

export function inReferencePicker() {
  return (
    window.parent !== window &&
    new URLSearchParams(window.location.search).get("picker") === "1"
  );
}

export function chatHome() {
  const mode = new URLSearchParams(window.location.search).get("chat");
  return mode === "embedded" ? "/embed/dyxz/" : "/chat";
}

export class ReferenceTransferError extends Error {}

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
  if (!response.ok) {
    const errors: Record<number, string> = {
      403: "服务端拒绝转入（403），请联系管理员检查站点域名及代理配置。",
      413: "资料超过 128 KB，无法完整转入",
      422: "资料格式不符合要求，请刷新详情后重试。",
      429: "转入服务繁忙，请稍后重试。",
    };
    throw new ReferenceTransferError(
      errors[response.status] ??
        `转入失败（HTTP ${response.status}），请稍后重试。`,
    );
  }
  const { id, proof } = await response.json();
  signal.throwIfAborted();
  if (typeof id !== "string" || typeof proof !== "string")
    throw new ReferenceTransferError("转入服务返回异常，请稍后重试。");
  try {
    sessionStorage.setItem("mediabuddy.reference." + id, proof);
  } catch {
    throw new ReferenceTransferError(
      "无法保存引用凭证，请检查浏览器存储设置后重试。",
    );
  }
  return chatHome() + "#" + new URLSearchParams({ "media-reference": id });
}
