import type {
  FileDirectoryNode,
  MediaFileItem,
  MediaScope,
  MediaType,
} from "./types";

export const MEDIA_TYPE_LABELS: Record<string, string> = {
  video: "视频",
  audio: "音频",
  image: "图片",
  folder: "文件夹",
  font: "字体",
  text: "稿件",
  srt: "字幕",
  other: "其他",
};

export const MEDIA_SOURCE_TYPE_LABELS: Record<string, string> = {
  scene: "镜头",
  interview: "采访",
  finished: "成片",
};

export const MEDIA_SCOPE_LABELS: Record<MediaScope, string> = {
  PERSONAL: "个人库",
  PUBLIC: "公共库",
};

export function getMediaTypeLabel(type: string | undefined): string {
  return (type && MEDIA_TYPE_LABELS[type]) || "素材";
}

export function getMediaSourceLabel(sourceType: string | undefined): string {
  return (sourceType && MEDIA_SOURCE_TYPE_LABELS[sourceType]) || "素材";
}

/** 标签输入支持中英文逗号、分号、空格和换行。 */
export function parseMediaTags(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(/[\s,，;；]+/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
}

export function matchesMediaSelection(
  item: MediaFileItem,
  scope: MediaScope,
  mediaType: MediaType,
  sourceTypes?: string[],
): boolean {
  if (item.itemType === "folder") return false;
  if (item.scope && item.scope !== scope) return false;
  if (item.type && item.type !== mediaType) return false;
  if (sourceTypes?.length && !sourceTypes.includes(item.sourceType ?? ""))
    return false;
  return true;
}

export function findDirectoryName(
  nodes: FileDirectoryNode[],
  directoryId: string,
): string | null {
  for (const node of nodes) {
    if (String(node.id) === directoryId) return node.name || "未命名目录";
    const child = findDirectoryName(node.children ?? [], directoryId);
    if (child) return child;
  }
  return null;
}
