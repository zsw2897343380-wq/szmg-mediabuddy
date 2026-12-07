import { useEffect, useState } from "react";
import { Alert, Button, Spin } from "antd";
import { useTranslation } from "react-i18next";
import DocumentPreviewCore from "../DocumentPreviewCore";
import { getDocKind } from "../../utils/docKind";
import { apiErrorMessage } from "../../utils/apiError";

import styles from "./index.module.less";

export default function FilePreview({
  item,
  onDownload,
  fetchBlob,
}: {
  item: { name: string; mime_type: string; size_bytes: number };
  fetchBlob: (
    progress?: (loaded: number, total: number) => void,
    signal?: AbortSignal,
  ) => Promise<Blob>;
  onDownload: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const kind = getDocKind(item.name);
  const image =
    /^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(item.mime_type) ||
    /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(item.name);
  const media = /^(audio|video)\//i.test(item.mime_type);
  const binaryPreview = image || media;
  const textFile =
    item.mime_type.startsWith("text/") ||
    /\.(md|txt|csv|json|log|yaml|yml)$/i.test(item.name);
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (
      kind ||
      (!binaryPreview && !textFile) ||
      (textFile && item.size_bytes > 2 * 1024 * 1024)
    )
      return;
    const controller = new AbortController();
    let objectUrl = "";
    setContent(null);
    setError("");
    void fetchBlob(undefined, controller.signal)
      .then(async (blob) => {
        const value = binaryPreview
          ? URL.createObjectURL(new Blob([blob], { type: item.mime_type }))
          : await blob.text();
        if (binaryPreview) objectUrl = value;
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
  }, [
    fetchBlob,
    item.size_bytes,
    item.mime_type,
    binaryPreview,
    textFile,
    kind,
    retry,
    t,
  ]);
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
  if (
    (!binaryPreview && !textFile) ||
    (textFile && item.size_bytes > 2 * 1024 * 1024)
  )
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
  if (media)
    return item.mime_type.startsWith("video/") ? (
      <video className={styles.imagePreview} src={content} controls />
    ) : (
      <audio src={content} controls />
    );
  return image ? (
    <img className={styles.imagePreview} src={content} alt={item.name} />
  ) : (
    <pre className={styles.textPreview}>{content}</pre>
  );
}
