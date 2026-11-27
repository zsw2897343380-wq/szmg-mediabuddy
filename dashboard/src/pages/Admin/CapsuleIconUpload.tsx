import { useRef, useState } from "react";
import { Alert, Button, Space, Upload } from "antd";
import { useTranslation } from "react-i18next";
import { chatStartersApi } from "../../api/modules/chatStarters";
import StarterIcon from "../../components/StarterIcon";

export default function CapsuleIconUpload({
  value = "",
  onChange,
  onBusyChange,
}: {
  value?: string;
  onChange?: (value: string) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  return (
    <Space direction="vertical">
      <Space>
        {value && <StarterIcon icon_svg={value} />}
        <Upload
          accept=".svg,image/svg+xml"
          showUploadList={false}
          disabled={busy}
          beforeUpload={async (file) => {
            if (pending.current) return false;
            if (
              !file.name.toLowerCase().endsWith(".svg") ||
              file.size > 65536
            ) {
              setError(t("chatStarters.svgInvalid"));
              return false;
            }
            pending.current = true;
            setBusy(true);
            onBusyChange(true);
            setError("");
            try {
              const result = await chatStartersApi.uploadIcon(
                await file.text(),
              );
              onChange?.(result.svg);
            } catch {
              setError(t("chatStarters.svgInvalid"));
            } finally {
              pending.current = false;
              setBusy(false);
              onBusyChange(false);
            }
            return false;
          }}
        >
          <Button loading={busy}>{t("chatStarters.uploadSvg")}</Button>
        </Upload>
        {value && (
          <Button disabled={busy} onClick={() => onChange?.("")}>
            {t("common.delete")}
          </Button>
        )}
      </Space>
      {error && <Alert type="error" message={error} />}
    </Space>
  );
}
