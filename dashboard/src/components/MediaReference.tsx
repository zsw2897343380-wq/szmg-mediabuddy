import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Flame, Newspaper, X } from "lucide-react";
import {
  claimMediaReference,
  type MediaSnapshot,
} from "../api/modules/mediaReferences";
import { withReference } from "../utils/mediaReference";
import styles from "./MediaReference.module.less";

export function ReferenceCard({
  snapshot,
  onRemove,
  allowWeb,
  onChange,
  disabled,
}: {
  snapshot: MediaSnapshot;
  onRemove?: () => void;
  allowWeb?: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const Icon = snapshot.kind === "hotspot" ? Flame : Newspaper;
  const entries = Object.entries(snapshot.fields);
  return (
    <section className={styles.card}>
      <div className={styles.head}>
        <Icon size={15} />
        {t("mediaReference." + snapshot.kind)}
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            disabled={disabled}
            aria-label={t("mediaReference.remove")}
          >
            <X size={15} />
          </button>
        )}
      </div>
      <strong>{snapshot.title}</strong>
      <div className={styles.meta}>
        {entries
          .filter(([, v]) => v.length < 44)
          .slice(0, 3)
          .map(([k, v]) => k + " " + v)
          .join(" · ")}
      </div>
      <details>
        <summary>{t("mediaReference.details")}</summary>
        <dl>
          {entries.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </details>
      {onChange && (
        <label>
          <input
            disabled={disabled}
            type="checkbox"
            checked={allowWeb}
            onChange={(e) => onChange(e.target.checked)}
          />
          {t("mediaReference.web")}
        </label>
      )}
    </section>
  );
}

export function useMediaReference(
  userId: number | undefined,
  prefill: (prompt: string) => void,
  disabled = false,
  login?: () => void,
) {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const translate = useRef(t);
  translate.current = t;
  const id = new URLSearchParams(location.hash.slice(1)).get("media-reference");
  const [loaded, setLoaded] = useState<{
    id: string;
    userId: number;
    snapshot: MediaSnapshot;
  } | null>(null);
  const [failed, setFailed] = useState(false);
  const [allowWeb, setAllowWeb] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const snapshot =
    loaded && loaded.id === id && loaded.userId === userId
      ? loaded.snapshot
      : null;
  useEffect(() => {
    setAllowWeb(false);
    setFailed(false);
    setLoaded(null);
    if (!id || !userId) return;
    const ctrl = new AbortController();
    async function load(key: string, owner: number) {
      try {
        const data = await claimMediaReference(key, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setLoaded({ id: key, userId: owner, snapshot: data });
        prefill(
          translate.current("mediaReference." + data.kind + "Prompt", {
            title: data.title,
          }),
        );
      } catch {
        if (!ctrl.signal.aborted) setFailed(true);
      }
    }
    void load(id, userId);
    return () => ctrl.abort();
  }, [id, userId, attempt, prefill]);
  function clearProof() {
    if (!id) return;
    try {
      sessionStorage.removeItem("mediabuddy.reference." + id);
    } catch {
      /* storage unavailable */
    }
  }
  function remove() {
    if (!id) return;
    clearProof();
    const params = new URLSearchParams(location.hash.slice(1));
    params.delete("media-reference");
    navigate(
      {
        pathname: location.pathname,
        search: location.search,
        hash: params.toString(),
      },
      { replace: true, state: location.state },
    );
  }
  const card = !id ? null : snapshot ? (
    <ReferenceCard
      snapshot={snapshot}
      allowWeb={allowWeb}
      onChange={setAllowWeb}
      onRemove={remove}
      disabled={disabled}
    />
  ) : (
    <div className={styles.card} role="status">
      {failed ? (
        t("mediaReference.expired")
      ) : !userId && login ? (
        <button type="button" disabled={disabled} onClick={login}>
          {t("mediaReference.login")}
        </button>
      ) : (
        t("mediaReference.loading")
      )}
      {failed && (
        <button type="button" onClick={() => setAttempt((n) => n + 1)}>
          {t("common.retry")}
        </button>
      )}
      <button type="button" disabled={disabled} onClick={remove}>
        {t("mediaReference.remove")}
      </button>
    </div>
  );
  return {
    card,
    remove,
    clearProof,
    blocked: Boolean(id && !snapshot),
    format: (text: string) =>
      snapshot ? withReference(text, snapshot, allowWeb) : text,
  };
}
