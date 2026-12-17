import type { PageResult } from "@/shared/types/api";

export type MediaScope = "PERSONAL" | "PUBLIC";

export type MediaType =
  "video" | "audio" | "image" | "folder" | "font" | "text" | "srt" | "other";

export interface FileLibrary {
  id: string;
  name?: string | null;
  scope?: string | null;
  fileNumber?: number | null;
  directoryNumber?: number | null;
  intro?: string | null;
  tags?: string[] | null;
  status?: string | null;
  fileIdUrl?: string | null;
  thumbnailIdUrl?: string | null;
  createTime?: string;
  updateTime?: string;
}

export interface FileDirectoryNode {
  id: string;
  name?: string | null;
  parentId?: string | number | null;
  libraryId?: string | number | null;
  scope?: string | null;
  children?: FileDirectoryNode[] | null;
  tags?: string[] | null;
  createTime?: string;
  updateTime?: string;
}

export interface FileDirectoryTrees {
  personalLibraryId?: string | number | null;
  publicLibraryId?: string | number | null;
  personal?: FileDirectoryNode[] | null;
  public?: FileDirectoryNode[] | null;
}

export interface MediaFileItem {
  id: string;
  itemType?: string;
  libraryId?: string | number;
  parentId?: string | number | null;
  scope?: string;
  name?: string;
  type?: string;
  sourceType?: string;
  fileId?: string;
  fileIdUrl?: string;
  thumbnailIdUrl?: string | null;
  previewFileIdUrl?: string | null;
  fileSize?: number;
  mimeType?: string;
  tags?: string[] | null;
  description?: string | null;
  parseResult?: string | null;
  favorite?: boolean;
  createTime?: string;
  updateTime?: string;
}

export interface FileBrowseResult {
  folders?: MediaFileItem[];
  files?: PageResult<MediaFileItem> | null;
}

export interface MediaPickerConfig {
  title: string;
  scope: MediaScope;
  mediaType: MediaType;
  sourceTypes?: string[];
  multiple?: boolean;
}
