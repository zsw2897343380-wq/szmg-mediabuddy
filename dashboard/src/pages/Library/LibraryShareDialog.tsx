import { useEffect, useState } from "react";
import { Alert, Button, Modal, Popconfirm, Select, Spin, Tabs } from "antd";
import { useTranslation } from "react-i18next";
import {
  libraryApi,
  type LibraryItem,
  type LibraryShare,
} from "../../api/modules/library";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import InviteAccount from "../../components/InviteAccount";
import { apiErrorMessage } from "../../utils/apiError";
import { GroupAccess, InvitationLink } from "./LibraryAccess";
import styles from "./index.module.less";

export default function LibraryShareDialog({
  item,
  onClose,
}: {
  item: LibraryItem;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const user = useCurrentUser();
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

  const options = [
    { value: "viewer", label: t("library.viewer") },
    { value: "editor", label: t("library.editor") },
    ...(item.is_space && item.can_manage
      ? [{ value: "admin", label: t("libraryAccess.admin") }]
      : []),
  ];
  async function grant(
    account = username.trim(),
    role = permission,
    invite = true,
  ) {
    if (busy || !account) return;
    setBusy(true);
    setError("");
    try {
      setShares(await libraryApi.share(item.id, account, role));
      if (invite) setUsername("");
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
      setShares((rows) =>
        rows.filter(
          (row) => row.user_id !== userId || row.source_id !== item.id,
        ),
      );
    } catch (err) {
      setError(apiErrorMessage(err, t("library.actionFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      width={560}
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
      <Tabs
        items={[
          {
            key: "people",
            label: t("libraryAccess.people"),
            children: (
              <>
                <p>
                  {t(
                    item.is_space && item.can_manage
                      ? "libraryAccess.adminHint"
                      : "library.shareHint",
                  )}
                </p>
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
                    <InviteAccount
                      id="library-share-username"
                      label={t("library.shareUsername")}
                      scope={item.id}
                      load={libraryApi.candidates}
                      excluded={shares
                        .filter((s) => s.source_id === item.id)
                        .map((s) => s.username)}
                      value={username}
                      disabled={busy || loading}
                      onChange={setUsername}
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
                        options={options}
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
                <p>{t("libraryAccess.hint")}</p>
                {loading ? (
                  <Spin />
                ) : (
                  <ul
                    className={styles.shareList}
                    aria-label={t("library.sharedMembers")}
                  >
                    <li>
                      <div>
                        <strong>{item.owner_name}</strong>
                      </div>
                      <span>{t("libraryAccess.owner")}</span>
                    </li>
                    {shares.map((share) => (
                      <li key={share.source_id + ":" + share.user_id}>
                        <div>
                          <strong>
                            {share.display_name || share.username}
                          </strong>
                          {share.display_name &&
                            share.display_name !== share.username && (
                              <span>{share.username}</span>
                            )}
                          {share.source_id !== item.id && (
                            <span>
                              {t("libraryAccess.inherited", {
                                name: share.source_name,
                              })}
                            </span>
                          )}
                        </div>
                        {share.source_id !== item.id ||
                        share.user_id === user?.id ||
                        (share.permission === "admin" && !item.can_manage) ? (
                          <span>
                            {t(
                              share.permission === "admin"
                                ? "libraryAccess.admin"
                                : "library." + share.permission,
                            )}
                          </span>
                        ) : (
                          <>
                            <Select
                              aria-label={t("libraryAccess.role", {
                                name: share.username,
                              })}
                              disabled={busy}
                              value={share.permission}
                              options={options}
                              onChange={(value) =>
                                void grant(share.username, value, false)
                              }
                            />
                            <Popconfirm
                              title={t("libraryAccess.confirm", {
                                name: share.username,
                              })}
                              okText={t("library.revoke")}
                              cancelText={t("common.cancel")}
                              onConfirm={() => revoke(share.user_id)}
                            >
                              <Button
                                type="text"
                                danger
                                disabled={busy}
                                aria-label={t("library.revokeMember", {
                                  name: share.username,
                                })}
                              >
                                {t("library.revoke")}
                              </Button>
                            </Popconfirm>
                          </>
                        )}
                      </li>
                    ))}
                    {!shares.length && <li>{t("library.noShares")}</li>}
                  </ul>
                )}
              </>
            ),
          },
          {
            key: "groups",
            label: t("libraryAccess.groups"),
            children: (
              <GroupAccess id={item.id} busy={busy} setBusy={setBusy} />
            ),
          },
          {
            key: "link",
            label: t("libraryAccess.link"),
            children: (
              <InvitationLink id={item.id} busy={busy} setBusy={setBusy} />
            ),
          },
        ]}
      />
    </Modal>
  );
}
