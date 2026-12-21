import { useEffect, useState } from "react";
import { Button, Select } from "antd";
import { useTranslation } from "react-i18next";

type Candidate = { username: string; display_name: string | null };

export default function InviteAccount({
  id,
  label,
  scope,
  load,
  excluded,
  disabled,
  value,
  onChange,
}: {
  id?: string;
  label: string;
  scope: string;
  load: (id: string, signal: AbortSignal) => Promise<Candidate[]>;
  excluded: string[];
  disabled: boolean;
  value: string;
  onChange: (account: string) => void;
}) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<Candidate[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">(
    "loading",
  );
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    setStatus("loading");
    setRows([]);
    void load(scope, ctrl.signal)
      .then((accounts) => {
        if (ctrl.signal.aborted) return;
        setRows(accounts);
        setStatus("ready");
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setStatus("failed");
      });
    return () => ctrl.abort();
  }, [scope, load, retry]);
  if (status === "failed")
    return (
      <Button onClick={() => setRetry((x) => x + 1)}>
        {t("inviteAccount.retry")}
      </Button>
    );
  const skip = new Set(excluded);
  const options = rows
    .filter((m) => !skip.has(m.username))
    .map((m) => ({
      value: m.username,
      label:
        m.display_name && m.display_name !== m.username
          ? m.display_name + " · " + m.username
          : m.username,
    }));
  return (
    <Select
      id={id}
      aria-label={label}
      placeholder={t("inviteAccount.search")}
      style={{ width: "100%", minWidth: 0 }}
      allowClear
      showSearch
      loading={status === "loading"}
      disabled={disabled || status !== "ready"}
      value={value || undefined}
      options={options}
      filterOption={(q, o) =>
        !!o?.label.toLowerCase().includes(q.trim().toLowerCase())
      }
      notFoundContent={t(
        options.length ? "inviteAccount.noMatch" : "inviteAccount.empty",
      )}
      onChange={(v) => onChange(v ?? "")}
    />
  );
}
