import { useRef, useState, type ReactNode } from "react";
import { Button, type ButtonProps } from "antd";
import { useTranslation } from "react-i18next";
import { apiErrorMessage } from "../../utils/apiError";
import styles from "./index.module.less";

export function matchesFileAccept(file: File, accept: string): boolean {
  const rules = accept
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  if (!rules.length) return true;
  const name = file.name.toLowerCase();
  const mime = file.type.split(";")[0].trim().toLowerCase();
  return rules.some((rule) =>
    rule.startsWith(".")
      ? name.endsWith(rule)
      : rule.endsWith("/*")
      ? mime.startsWith(rule.slice(0, -1))
      : mime === rule,
  );
}

/** File selection and client validation; API calls remain in the caller's API module. */
export default function FileUploadButton({
  label,
  accept = "",
  maxSizeBytes,
  multiple = false,
  maxFiles,
  disabled = false,
  onSelect,
  icon,
  size,
  type,
  inputId,
}: {
  label: string;
  accept?: string;
  maxSizeBytes?: number;
  multiple?: boolean;
  maxFiles?: number;
  disabled?: boolean;
  onSelect: (files: File[]) => void | Promise<void>;
  icon?: ReactNode;
  size?: ButtonProps["size"];
  type?: ButtonProps["type"];
  inputId?: string;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const select = async (files: File[]) => {
    if (disabled || locked.current || !files.length) return;
    setError("");
    const limit = multiple ? maxFiles : 1;
    if (limit !== undefined && files.length > limit) {
      setError(t("uploadControl.tooMany", { count: limit }));
      return;
    }
    for (const file of files) {
      if (!matchesFileAccept(file, accept)) {
        setError(
          t("uploadControl.badType", { name: file.name, formats: accept }),
        );
        return;
      }
      if (maxSizeBytes !== undefined && file.size > maxSizeBytes) {
        setError(
          t("uploadControl.tooLarge", {
            name: file.name,
            size: maxSizeBytes / 1024 / 1024,
          }),
        );
        return;
      }
    }
    locked.current = true;
    setBusy(true);
    try {
      await onSelect(files);
    } catch (err) {
      setError(apiErrorMessage(err, t("uploadControl.failed"), t));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  return (
    <span className={styles.control}>
      <Button
        htmlType="button"
        disabled={disabled || busy}
        loading={busy}
        icon={icon}
        size={size}
        type={type}
        onClick={() => input.current?.click()}
      >
        {label}
      </Button>
      <input
        ref={input}
        id={inputId}
        className={styles.input}
        type="file"
        tabIndex={-1}
        aria-label={label}
        accept={accept || undefined}
        multiple={multiple}
        disabled={disabled || busy}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void select(files);
        }}
      />
      {error && (
        <span role="alert" className={styles.error}>
          {error}
        </span>
      )}
    </span>
  );
}
