import { useEffect, useState } from "react";
import { Alert, Button, Modal, Spin } from "antd";
import { Folder } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  libraryApi,
  type LibraryItem,
  type LibraryListing,
} from "../../api/modules/library";
import { apiErrorMessage } from "../../utils/apiError";
import styles from "./index.module.less";

export default function LibraryMoveDialog({
  item,
  onClose,
  onMoved,
}: {
  item: LibraryItem;
  onClose: () => void;
  onMoved: () => void;
}) {
  const { t } = useTranslation();
  const [view, setView] = useState<"mine" | "spaces">("mine");
  const [parentId, setParentId] = useState<string | null>(null);
  const [listing, setListing] = useState<LibraryListing | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void libraryApi
      .list(
        { parent_id: parentId, view, file_type: "folder", limit: 100, offset },
        controller.signal,
      )
      .then((result) => {
        if (!controller.signal.aborted) setListing(result);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted)
          setError(apiErrorMessage(err, t("library.loadFailed"), t));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [view, parentId, revision, offset, t]);
  function browse(id: string | null) {
    setParentId(id);
    setOffset(0);
  }
  async function move() {
    if (busy || loading) return;
    setBusy(true);
    setError("");
    try {
      await libraryApi.move(item.id, parentId);
      onMoved();
    } catch (err) {
      setError(apiErrorMessage(err, t("library.actionFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      title={t("library.moveTitle", { name: item.name })}
      onCancel={() => {
        if (!busy) onClose();
      }}
      onOk={() => void move()}
      confirmLoading={busy}
      closable={!busy}
      maskClosable={!busy}
      keyboard={!busy}
      cancelButtonProps={{ disabled: busy }}
      okButtonProps={{
        disabled:
          loading ||
          Boolean(error) ||
          !listing?.can_write ||
          (view === "spaces" && !parentId) ||
          parentId === item.parent_id,
      }}
      okText={t("library.moveHere")}
      cancelText={t("library.cancel")}
    >
      <p>{t("library.moveHint")}</p>
      <div className={styles.views}>
        {(["mine", "spaces"] as const).map((key) => (
          <button
            key={key}
            type="button"
            disabled={busy}
            aria-pressed={view === key}
            onClick={() => {
              setView(key);
              browse(null);
            }}
          >
            {t(key === "mine" ? "library.myFiles" : "library.teamSpaces")}
          </button>
        ))}
      </div>
      <nav className={styles.breadcrumbs} aria-label={t("library.destination")}>
        <button type="button" disabled={busy} onClick={() => browse(null)}>
          {t(view === "mine" ? "library.myFiles" : "library.teamSpaces")}
        </button>
        {listing?.breadcrumbs.map((crumb) => (
          <span key={crumb.id}>
            {" "}
            /{" "}
            <button
              type="button"
              disabled={busy}
              onClick={() => browse(crumb.id)}
            >
              {crumb.name}
            </button>
          </span>
        ))}
      </nav>
      {error && (
        <Alert
          type="error"
          message={error}
          action={
            <Button
              disabled={busy}
              onClick={() => setRevision((value) => value + 1)}
            >
              {t("library.retry")}
            </Button>
          }
        />
      )}
      {loading ? (
        <Spin />
      ) : (
        !error && (
          <ul
            className={styles.folderList}
            aria-label={t("library.destinationFolders")}
          >
            {listing?.items
              .filter((folder) => folder.can_manage && folder.id !== item.id)
              .map((folder) => (
                <li key={folder.id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => browse(folder.id)}
                  >
                    <Folder size={18} />
                    {folder.name}
                  </button>
                </li>
              ))}
            {!listing?.items.some(
              (folder) => folder.can_manage && folder.id !== item.id,
            ) && <li>{t("library.noFolders")}</li>}
          </ul>
        )
      )}
      <div className={styles.toolbarActions}>
        {offset > 0 && (
          <Button
            disabled={busy || loading}
            onClick={() => setOffset((value) => value - 100)}
          >
            {t("library.previousFolders")}
          </Button>
        )}
        {listing && offset + 100 < listing.total && (
          <Button
            disabled={busy || loading}
            onClick={() => setOffset((value) => value + 100)}
          >
            {t("library.nextFolders")}
          </Button>
        )}
      </div>
    </Modal>
  );
}
