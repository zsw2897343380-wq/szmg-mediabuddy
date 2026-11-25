import { useEffect, useState } from "react";
import { Alert, Button, Modal, Select } from "antd";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { message } from "@/utils/antdMessage";
import { skillPackagesApi } from "../../api/modules/skillPackages";
import type { SkillPackage } from "../../api/types/skillPackage";
import { apiErrorMessage, parseApiError } from "../../utils/apiError";
import { SkillImportModal } from "../Agent/Skills/components/SkillImportModal";

export default function CatalogImport({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [packages, setPackages] = useState<SkillPackage[]>([]);
  const [target, setTarget] = useState<string>();
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setConfirmed(false);
    setTarget(undefined);
    setError("");
    setPackages([]);
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    skillPackagesApi
      .listWritable()
      .then((rows) => {
        if (!cancelled)
          setPackages(
            rows.filter(
              (pack) =>
                pack.shared &&
                (pack.visibility ?? "all") === "all" &&
                pack.copy_policy !== "deny",
            ),
          );
      })
      .catch((err) => {
        if (!cancelled)
          setError(apiErrorMessage(err, t("skills.packagesLoadFailed"), t));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, t]);
  return (
    <>
      <Modal
        title={t("capabilityCenter.importSkill")}
        open={open && !confirmed}
        onCancel={onClose}
        onOk={() => setConfirmed(true)}
        okText={t("capabilityCenter.nextStep")}
        okButtonProps={{ disabled: !target || loading }}
      >
        <p>{t("capabilityCenter.importToDatabase")}</p>
        {error && <Alert type="error" message={error} />}
        <Select
          style={{ width: "100%" }}
          aria-label={t("capabilityCenter.importTarget")}
          placeholder={t("capabilityCenter.importTarget")}
          value={target}
          onChange={setTarget}
          loading={loading}
          options={packages.map((pack) => ({
            value: pack.id,
            label: pack.name,
          }))}
        />
        <Button
          type="link"
          onClick={() => {
            onClose();
            navigate("/skill-packages");
          }}
        >
          {t("capabilityCenter.manageOrCreatePackage")}
        </Button>
      </Modal>
      <SkillImportModal
        open={open && confirmed}
        importing={importing}
        onClose={onClose}
        onImportUrl={async (url, options) => {
          if (!target || importing) return false;
          setImporting(true);
          try {
            await skillPackagesApi.importSkill(target, {
              bundle_url: url,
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
          if (!target || importing) return false;
          setImporting(true);
          const summary = { imported: 0, skipped: 0, failed: 0 };
          try {
            for (const skill of skills) {
              try {
                await skillPackagesApi.createSkill(target, {
                  name: skill.slug,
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
    </>
  );
}
