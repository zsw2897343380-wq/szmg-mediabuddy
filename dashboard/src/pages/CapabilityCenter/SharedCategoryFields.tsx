import { useId } from "react";
import { AutoComplete, Input } from "antd";
import { useTranslation } from "react-i18next";
import type { SharedSkill } from "../../api/modules/sharedSkills";

export default function SharedCategoryFields({
  entries,
  primary,
  secondary,
  onPrimary,
  onSecondary,
  disabled = false,
  defaultPrimary = "recommended",
  defaultPrimaryLabel,
  secondaryLabel,
  secondaryLabels = {},
}: {
  entries: Pick<SharedSkill, "primary_category" | "category">[];
  primary: string;
  secondary: string;
  onPrimary: (value: string) => void;
  onSecondary: (value: string) => void;
  disabled?: boolean;
  defaultPrimary?: string;
  defaultPrimaryLabel?: string;
  secondaryLabel?: string;
  secondaryLabels?: Record<string, string>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const recommended = defaultPrimaryLabel ?? t("skills.rankingRecommended");
  const primaries = [
    ...new Set([defaultPrimary, ...entries.map((e) => e.primary_category)]),
  ];
  const categories = [
    ...new Set(
      entries
        .filter((e) => e.primary_category === primary)
        .map((e) => e.category)
        .filter(Boolean),
    ),
  ];
  return (
    <>
      <div style={{ marginBottom: 16 }}>
        <label htmlFor={`${id}-primary`}>
          {t("sharedSkills.primaryCategory")}
        </label>
        <AutoComplete
          id={`${id}-primary`}
          value={primary === defaultPrimary ? recommended : primary}
          onChange={(value) => {
            onPrimary(
              value === recommended ? defaultPrimary : value.slice(0, 80),
            );
            onSecondary("");
          }}
          options={primaries.map((value) => ({
            value: value === defaultPrimary ? recommended : value,
          }))}
          filterOption={(input, option) =>
            !!option?.value.toLowerCase().includes(input.toLowerCase())
          }
          disabled={disabled}
          style={{ display: "block", marginTop: 8 }}
        >
          <Input name="primary_category" required />
        </AutoComplete>
      </div>
      <div style={{ marginBottom: 16 }}>
        <label htmlFor={`${id}-secondary`}>
          {secondaryLabel ?? t("capabilityCenter.skillCategory")}
        </label>
        <AutoComplete
          id={`${id}-secondary`}
          value={secondaryLabels[secondary] ?? secondary}
          onChange={(value) =>
            onSecondary(
              Object.entries(secondaryLabels).find(
                ([, label]) => label === value,
              )?.[0] ?? value.slice(0, 80),
            )
          }
          options={categories.map((value) => ({
            value: secondaryLabels[value] ?? value,
          }))}
          filterOption={(input, option) =>
            !!option?.value.toLowerCase().includes(input.toLowerCase())
          }
          disabled={disabled}
          style={{ display: "block", marginTop: 8 }}
        >
          <Input name="category" />
        </AutoComplete>
      </div>
      <p>{t("sharedSkills.categoryHint")}</p>
    </>
  );
}
