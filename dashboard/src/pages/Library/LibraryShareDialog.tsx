import { useEffect, useState } from "react";
import { Alert, Button, Input, Modal, Select, Spin } from "antd";
import { useTranslation } from "react-i18next";
import {
  libraryApi,
  type LibraryItem,
  type LibraryShare,
} from "../../api/modules/library";
import { apiErrorMessage } from "../../utils/apiError";
import styles from "./index.module.less";

export default function LibraryShareDialog({
  item,
  onClose,
}: {
  item: LibraryItem;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [shares, setShares] = useState<LibraryShare[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [username, setUsername] = useState("");
  const [permission, setPermission] =
    useState<LibraryShare["permission"]>("viewer");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void libraryApi
      .shares(item.id, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setShares(rows);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted)
          setError(apiErrorMessage(err, t("library.loadFailed"), t));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [item.id, revision, t]);

  async function grant() {
    if (busy || !username.trim()) return;
    setBusy(true);
    setError("");
    try {
      setShares(await libraryApi.share(item.id, username.trim(), permission));
      setUsername("");
    } catch (err) {
      setError(apiErrorMessage(err, t("library.actionFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  async function revoke(userId: number) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await libraryApi.unshare(item.id, userId);
      setShares((rows) => rows.filter((row) => row.user_id !== userId));
    } catch (err) {
      setError(apiErrorMessage(err, t("library.actionFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      title={t("library.shareTitle", { name: item.name })}
      onCancel={() => {
        if (!busy) onClose();
      }}
      footer={
        <Button onClick={onClose} disabled={busy}>
          {t("library.close")}
        </Button>
      }
      closable={!busy}
      maskClosable={!busy}
      keyboard={!busy}
    >
      <p>{t("library.shareHint")}</p>
      {error && (
        <Alert
          type="error"
          message={error}
          className={styles.error}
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
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void grant();
        }}
      >
        <div className={styles.field}>
          <label htmlFor="library-share-username">
            {t("library.shareUsername")}
          </label>
          <Input
            id="library-share-username"
            value={username}
            maxLength={128}
            autoComplete="off"
            disabled={busy || loading}
            onChange={(event) => setUsername(event.target.value)}
          />
        </div>
        <div className={styles.shareControls}>
          <div className={styles.permissionField}>
            <label htmlFor="library-share-permission">
              {t("library.permission")}
            </label>
            <Select
              id="library-share-permission"
              value={permission}
              disabled={busy || loading}
              onChange={setPermission}
              options={[
                { value: "viewer", label: t("library.viewer") },
                { value: "editor", label: t("library.editor") },
              ]}
            />
          </div>
          <Button
            type="primary"
            htmlType="submit"
            loading={busy}
            disabled={loading || !username.trim()}
          >
            {t("library.grantShare")}
          </Button>
        </div>
      </form>
      {loading ? (
        <Spin />
      ) : (
        <ul
          className={styles.shareList}
          aria-label={t("library.sharedMembers")}
        >
          {shares.map((share) => (
            <li key={share.user_id}>
              <div>
                <strong>{share.display_name || share.username}</strong>
                <span>
                  {share.username} · {t(`library.${share.permission}`)}
                </span>
              </div>
              <Button
                danger
                disabled={busy}
                onClick={() => void revoke(share.user_id)}
                aria-label={t("library.revokeMember", { name: share.username })}
              >
                {t("library.revoke")}
              </Button>
            </li>
          ))}
          {!shares.length && <li>{t("library.noShares")}</li>}
        </ul>
      )}
    </Modal>
  );
}
