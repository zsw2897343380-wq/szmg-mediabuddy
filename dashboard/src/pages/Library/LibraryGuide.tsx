import { useState } from "react";
import { Button } from "antd";
import { useTranslation } from "react-i18next";
import type { LibraryView } from "../../api/modules/library";
import styles from "./index.module.less";

export default function LibraryGuide({
  onBrowse,
}: {
  onBrowse: (view: LibraryView | "artifacts") => void;
}) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(true);
  if (!visible)
    return (
      <Button
        type="link"
        className={styles.guideRestore}
        onClick={() => setVisible(true)}
      >
        {t("library.showGuide")}
      </Button>
    );
  return (
    <section className={styles.guide} aria-label={t("library.guideTitle")}>
      <div className={styles.guideHeading}>
        <h3>{t("library.guideTitle")}</h3>
        <Button type="text" onClick={() => setVisible(false)}>
          {t("library.dismissGuide")}
        </Button>
      </div>
      <div className={styles.guideCards}>
        {(
          [
            { key: "organize", view: "mine" },
            { key: "collaborate", view: "spaces" },
            { key: "reuse", view: "artifacts" },
          ] as const
        ).map((item) => (
          <article key={item.key}>
            <h4>{t(`library.guide_${item.key}_title`)}</h4>
            <p>{t(`library.guide_${item.key}_body`)}</p>
            <Button type="link" onClick={() => onBrowse(item.view)}>
              {t(`library.guide_${item.key}_action`)}
            </Button>
          </article>
        ))}
      </div>
      <details className={styles.guideDetails}>
        <summary>{t("library.examplesTitle")}</summary>
        <p>{t("library.examplesBody")}</p>
      </details>
    </section>
  );
}
