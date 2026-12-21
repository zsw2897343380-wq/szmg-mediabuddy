import { useEffect, useState } from "react";
import { Alert, Button, Spin } from "antd";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { libraryApi, type LibraryInvite } from "../../api/modules/library";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import styles from "../Projects/Invitation.module.less";

export default function LibraryJoin() {
  const { itemId: id = "" } = useParams();
  const token = useLocation().hash.slice(1);
  const navigate = useNavigate();
  const { t } = useTranslation();
  const zone = useServerTimezone();
  const [info, setInfo] = useState<LibraryInvite>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    setInfo(undefined);
    setFailed(false);
    void libraryApi
      .previewLink(id, token, ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) setInfo(data);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [id, token]);
  async function accept() {
    if (busy) return;
    setBusy(true);
    try {
      const { item } = await libraryApi.acceptLink(id, token);
      navigate("/library", {
        replace: true,
        state: { libraryInvitation: item },
      });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={styles.stage}>
      <section className={styles.card}>
        {failed ? (
          <Alert type="error" message={t("libraryAccess.invalid")} />
        ) : !info ? (
          <Spin />
        ) : (
          <>
            <div>
              {t(
                info.is_space
                  ? "libraryAccess.spaceInvite"
                  : "libraryAccess.nodeInvite",
                { name: info.inviter },
              )}
            </div>
            <h2>{info.name}</h2>
            <div className={styles.line}>
              {t("library.permission")}
              <strong>{t("library." + info.permission)}</strong>
            </div>
            <div className={styles.line}>
              {t("libraryAccess.expires")}
              <span>{formatServerDateTime(info.expires_at, zone)}</span>
            </div>
            <Button type="primary" loading={busy} onClick={() => void accept()}>
              {t("libraryAccess.accept")}
            </Button>
          </>
        )}
        <Button
          disabled={busy}
          onClick={() => navigate("/library", { replace: true })}
        >
          {t("libraryAccess.return")}
        </Button>
      </section>
    </div>
  );
}
