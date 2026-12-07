import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Spin } from "antd";
import { useTranslation } from "react-i18next";
import DocumentPreviewCore from "../../components/DocumentPreviewCore";
import { getDocKind } from "../../utils/docKind";
import { apiErrorMessage } from "../../utils/apiError";
import { libraryApi, type LibraryItem } from "../../api/modules/library";
import styles from "./index.module.less";

export default function LibraryPreview({
  item,
  onDownload,
}: {
  item: LibraryItem;
  onDownload: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const kind = getDocKind(item.name);
  const image = /^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(item.mime_type);
  const textFile =
    item.mime_type.startsWith("text/") ||
    /\.(md|txt|csv|json|log|yaml|yml)$/i.test(item.name);
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const fetchBlob = useCallback(
    (
      progress?: (loaded: number, total: number) => void,
      signal?: AbortSignal,
    ) => libraryApi.file(item.id, "inline", signal, progress),
    [item.id],
  );
  useEffect(() => {
    if (
      kind ||
      (!image && !textFile) ||
      (textFile && item.size_bytes > 2 * 1024 * 1024)
    )
      return;
    const controller = new AbortController();
    let objectUrl = "";
    setContent(null);
    setError("");
    void libraryApi
      .file(item.id, "inline", controller.signal)
      .then(async (blob) => {
        const value = image ? URL.createObjectURL(blob) : await blob.text();
        if (image) objectUrl = value;
        if (controller.signal.aborted) {
          if (objectUrl) URL.revokeObjectURL(objectUrl);
          return;
        }
        setContent(value);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted)
          setError(apiErrorMessage(err, t("library.previewFailed"), t));
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item.id, item.size_bytes, image, textFile, kind, retry, t]);
  if (kind)
    return (
      <div className={styles.documentPreview}>
        <DocumentPreviewCore
          kind={kind}
          filename={item.name}
          fetchBlob={fetchBlob}
          onDownload={onDownload}
        />
      </div>
    );
  if ((!image && !textFile) || (textFile && item.size_bytes > 2 * 1024 * 1024))
    return (
      <div className={styles.empty}>
        <p>{t("library.downloadToPreview")}</p>
        <Button onClick={() => void onDownload()}>
          {t("library.download")}
        </Button>
      </div>
    );
  if (error)
    return (
      <Alert
        type="error"
        message={error}
        action={
          <Button onClick={() => setRetry((n) => n + 1)}>
            {t("library.retry")}
          </Button>
        }
      />
    );
  if (content === null)
    return (
      <div className={styles.empty}>
        <Spin />
      </div>
    );
  return image ? (
    <img className={styles.imagePreview} src={content} alt={item.name} />
  ) : (
    <pre className={styles.textPreview}>{content}</pre>
  );
}
