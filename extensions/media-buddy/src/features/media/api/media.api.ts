import { apiGet, apiPost } from "@/services/http";
import type { ApiResponse, PageResult, QueryParams } from "@/shared/types/api";
import type {
  FileBrowseResult,
  FileDirectoryTrees,
  FileLibrary,
  MediaFileItem,
} from "../model/types";

export const mediaApi = {
  personalLibrary(): Promise<ApiResponse<FileLibrary>> {
    return apiGet<ApiResponse<FileLibrary>>("/file/manage/personalLibrary");
  },

  publicLibrary(): Promise<ApiResponse<FileLibrary>> {
    return apiGet<ApiResponse<FileLibrary>>("/file/manage/publicLibrary");
  },

  directoryTree(): Promise<ApiResponse<FileDirectoryTrees>> {
    return apiGet<ApiResponse<FileDirectoryTrees>>(
      "/file/manage/directoryTree",
    );
  },

  browse(params: QueryParams): Promise<ApiResponse<FileBrowseResult>> {
    return apiGet<ApiResponse<FileBrowseResult>>("/file/manage/browse", params);
  },

  search(params: QueryParams): Promise<PageResult<MediaFileItem>> {
    return apiGet<PageResult<MediaFileItem>>("/file/manage/search", params);
  },

  matchByTags(tags: string[]): Promise<ApiResponse<MediaFileItem[]>> {
    return apiPost<ApiResponse<MediaFileItem[]>>("/file/manage/matchByTags", {
      tags,
    });
  },
};
