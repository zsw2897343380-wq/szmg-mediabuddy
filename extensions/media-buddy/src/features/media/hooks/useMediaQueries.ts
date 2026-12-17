import { useAsyncData } from "@/hooks/useAsyncData";
import type { QueryParams } from "@/shared/types/api";
import { mediaApi } from "../api/media.api";
import type { MediaScope } from "../model/types";

export function useMediaLibrary(scope: MediaScope) {
  return useAsyncData(
    () =>
      (scope === "PUBLIC"
        ? mediaApi.publicLibrary()
        : mediaApi.personalLibrary()
      ).then((result) => result.data),
    `media:library:${scope}`,
  );
}

export function useMediaDirectoryTree() {
  return useAsyncData(
    () => mediaApi.directoryTree().then((result) => result.data),
    "media:directory-tree",
  );
}

export function useMediaBrowse(params: QueryParams, enabled: boolean) {
  return useAsyncData(
    () => mediaApi.browse(params).then((result) => result.data),
    `media:browse:${JSON.stringify(params)}`,
    { enabled },
  );
}

export function useMediaSearch(params: QueryParams, enabled: boolean) {
  return useAsyncData(
    () => mediaApi.search(params),
    `media:search:${JSON.stringify(params)}`,
    {
      enabled,
    },
  );
}
