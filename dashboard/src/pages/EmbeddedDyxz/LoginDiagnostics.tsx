import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import type { LoginDiagnosticEntry } from "./loginDiagnosticData";
import styles from "./LoginDiagnostics.module.less";

export default function LoginDiagnostics({
  entries,
  onClear,
}: {
  entries: LoginDiagnosticEntry[];
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const last = entries[entries.length - 1];
  useEffect(() => {
    if (
      last?.stage.endsWith(".failed") ||
      last?.stage === "native.check_failed"
    )
      setOpen(true);
  }, [last]);
  return (
    <details
      className={styles.panel}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        {t("embedded.diagnostics.title")} · 2026-11-26.2 ({entries.length}/30)
      </summary>
      <div className={styles.body}>
        <p>{t("embedded.diagnostics.hint")}</p>
        <button type="button" onClick={onClear}>
          {t("embedded.diagnostics.clear")}
        </button>
        <ol aria-label={t("embedded.diagnostics.title")}>
          {entries.map((entry, index) => (
            <li key={index}>
              <code>
                +{entry.elapsed}ms {entry.stage} {JSON.stringify(entry.fields)}
              </code>
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}
