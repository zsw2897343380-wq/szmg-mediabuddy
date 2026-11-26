import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { SharedCategory } from "../../api/modules/sharedCategories";

export default function SharedCategoryFields({
  categories,
  primary,
  secondary,
  onPrimary,
  onSecondary,
  disabled = false,
  secondaryLabel,
}: {
  categories: SharedCategory[];
  primary: string;
  secondary: string;
  onPrimary: (value: string) => void;
  onSecondary: (value: string) => void;
  disabled?: boolean;
  secondaryLabel?: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const roots = categories.filter((entry) => entry.parent_id === null);
  const root = roots.find((entry) => entry.category_key === primary);
  const children = categories.filter(
    (entry) => entry.parent_id === root?.category_id,
  );
  const fieldStyle = {
    display: "block",
    width: "100%",
    marginTop: 8,
    padding: 8,
    borderRadius: 8,
    border: "1px solid var(--fn-border-secondary)",
    background: "var(--fn-bg-container)",
    color: "var(--fn-text-primary)",
  };
  return (
    <>
      <div style={{ marginBottom: 16 }}>
        <label htmlFor={`${id}-primary`}>
          {t("sharedSkills.primaryCategory")}
        </label>
        <select
          id={`${id}-primary`}
          name="primary_category"
          required
          value={primary}
          onChange={(event) => {
            onPrimary(event.target.value);
            onSecondary("");
          }}
          disabled={disabled}
          style={fieldStyle}
        >
          <option value="">{t("sharedCategories.choose")}</option>
          {roots.map((entry) => (
            <option key={entry.category_id} value={entry.category_key}>
              {entry.name}
            </option>
          ))}
        </select>
      </div>
      <div style={{ marginBottom: 16 }}>
        <label htmlFor={`${id}-secondary`}>
          {secondaryLabel ?? t("capabilityCenter.skillCategory")}
        </label>
        <select
          id={`${id}-secondary`}
          name="category"
          value={secondary}
          onChange={(event) => onSecondary(event.target.value)}
          disabled={disabled || !root}
          style={fieldStyle}
        >
          <option value="">{t("capabilityCenter.uncategorized")}</option>
          {children.map((entry) => (
            <option key={entry.category_id} value={entry.category_key}>
              {entry.name}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}
