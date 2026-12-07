import { useCallback } from "react";
import FilePreview from "../../components/FilePreview";
import { libraryApi, type LibraryItem } from "../../api/modules/library";

export default function LibraryPreview({
  item,
  onDownload,
}: {
  item: LibraryItem;
  onDownload: () => Promise<void>;
}) {
  const fetchBlob = useCallback(
    (
      progress?: (loaded: number, total: number) => void,
      signal?: AbortSignal,
    ) => libraryApi.file(item.id, "inline", signal, progress),
    [item.id],
  );
  return (
    <FilePreview
      key={item.id}
      item={item}
      fetchBlob={fetchBlob}
      onDownload={onDownload}
    />
  );
}
