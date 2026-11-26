import { useEffect, useId, useState } from "react";
import { AutoComplete } from "antd";
import { useTranslation } from "react-i18next";
import { message } from "@/utils/antdMessage";
import { sharedSkillsApi } from "../../api/modules/sharedSkills";
import { apiErrorMessage, parseApiError } from "../../utils/apiError";
import { SkillImportModal } from "../Agent/Skills/components/SkillImportModal";

export default function CatalogImport({
  open,
  onClose,
  onImported,
  categories = [],
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
  categories?: string[];
}) {
  const { t } = useTranslation();
  const [importing, setImporting] = useState(false);
  const [category, setCategory] = useState("");
  const categoryId = useId();
  useEffect(() => {
    if (!open) setCategory("");
  }, [open]);
  return (
    <SkillImportModal
      open={open}
      importing={importing}
      onClose={onClose}
      extraFields={
        <div style={{ marginBottom: 16 }}>
          <label htmlFor={categoryId}>
            {t("capabilityCenter.skillCategory")}
          </label>
          <AutoComplete
            id={categoryId}
            style={{ display: "block", width: "100%", marginTop: 8 }}
            value={category}
            onChange={setCategory}
            options={categories
              .filter((value) => value.includes(category))
              .map((value) => ({ value }))}
            placeholder={t("capabilityCenter.skillCategoryHint")}
            maxLength={80}
            disabled={importing}
          />
          <p>{t("capabilityCenter.importToDatabase")}</p>
        </div>
      }
      onImportUrl={async (url, options) => {
        if (importing) return false;
        setImporting(true);
        try {
          await sharedSkillsApi.importSkill({
            bundle_url: url,
            category: category.trim(),
            overwrite: options.overwrite,
          });
          onImported();
          message.success(t("skills.importSuccess"));
          return true;
        } catch (err) {
          message.error(apiErrorMessage(err, t("skills.importFailed"), t));
          return false;
        } finally {
          setImporting(false);
        }
      }}
      onImportZip={async (skills, options) => {
        if (importing) return false;
        setImporting(true);
        const summary = { imported: 0, skipped: 0, failed: 0 };
        try {
          for (const skill of skills) {
            try {
              await sharedSkillsApi.createSkill({
                slug: skill.slug,
                category: category.trim(),
                files: skill.files.map((file) => ({
                  path: file.path,
                  content_base64: file.contentBase64,
                })),
                overwrite: options.overwrite,
              });
              summary.imported += 1;
            } catch (err) {
              if (
                !options.overwrite &&
                parseApiError(err)?.code === "SKILL_ALREADY_EXISTS"
              )
                summary.skipped += 1;
              else summary.failed += 1;
            }
          }
          onImported();
          const notify = summary.failed ? message.warning : message.success;
          notify(t("skills.zipImportSummary", summary));
          return summary;
        } finally {
          setImporting(false);
        }
      }}
    />
  );
}
