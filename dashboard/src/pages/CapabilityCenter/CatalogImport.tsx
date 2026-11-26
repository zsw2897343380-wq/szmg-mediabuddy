import { useEffect, useState } from "react";
import { Checkbox } from "antd";
import { useTranslation } from "react-i18next";
import { message } from "@/utils/antdMessage";
import { sharedSkillsApi } from "../../api/modules/sharedSkills";
import type { SharedCategory } from "../../api/modules/sharedCategories";
import { apiErrorMessage, parseApiError } from "../../utils/apiError";
import SharedCategoryFields from "./SharedCategoryFields";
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
  categories?: SharedCategory[];
}) {
  const { t } = useTranslation();
  const [importing, setImporting] = useState(false);
  const [category, setCategory] = useState("");
  const [primary, setPrimary] = useState("");
  const [published, setPublished] = useState(true);
  useEffect(() => {
    if (!open) {
      setCategory("");
      setPrimary("");
      setPublished(true);
    }
  }, [open]);
  return (
    <SkillImportModal
      open={open}
      importing={importing}
      onClose={onClose}
      extraFields={
        <div style={{ marginBottom: 16 }}>
          <SharedCategoryFields
            categories={categories}
            primary={primary}
            secondary={category}
            onPrimary={setPrimary}
            onSecondary={setCategory}
            disabled={importing}
          />
          <Checkbox
            checked={published}
            onChange={(event) => setPublished(event.target.checked)}
            disabled={importing}
          >
            {t("sharedSkills.publishAfterImport")}
          </Checkbox>
          <p>{t("capabilityCenter.importToDatabase")}</p>
        </div>
      }
      onImportUrl={async (url, options) => {
        if (importing) return false;
        if (!primary.trim()) {
          message.error(t("sharedSkills.primaryRequired"));
          return false;
        }
        setImporting(true);
        try {
          await sharedSkillsApi.importSkill({
            bundle_url: url,
            category: category.trim(),
            primary_category: primary.trim(),
            published,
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
        if (!primary.trim()) {
          message.error(t("sharedSkills.primaryRequired"));
          return false;
        }
        setImporting(true);
        const summary = { imported: 0, skipped: 0, failed: 0 };
        try {
          for (const skill of skills) {
            try {
              await sharedSkillsApi.createSkill({
                slug: skill.slug,
                category: category.trim(),
                primary_category: primary.trim(),
                published,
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
