import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Input,
  Popconfirm,
  Select,
  Space,
  Spin,
  Tag,
} from "antd";
import { Copy, Link2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  libraryApi,
  type LibraryGroups,
  type LibraryRole,
  type LibraryLink,
} from "../../api/modules/library";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import { copyText } from "../../utils/copyText";
import { routerBasename } from "../../utils/publicUrl";
import { apiErrorMessage } from "../../utils/apiError";
import styles from "./index.module.less";

type Props = { id: string; busy: boolean; setBusy: (busy: boolean) => void };

function Role({
  value,
  disabled,
  label,
  onChange,
}: {
  value: LibraryRole;
  disabled: boolean;
  label: string;
  onChange: (role: LibraryRole) => void;
}) {
  const { t } = useTranslation();
  return (
    <Select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={onChange}
      options={["viewer", "editor"].map((v) => ({
        value: v,
        label: t("library." + v),
      }))}
    />
  );
}

export function GroupAccess({ id, busy, setBusy }: Props) {
  const { t } = useTranslation();
  const [data, setData] = useState<LibraryGroups>();
  const [error, setError] = useState("");
  const [group, setGroup] = useState<string>();
  const [role, setRole] = useState<LibraryRole>("viewer");
  useEffect(() => {
    const ctrl = new AbortController();
    void libraryApi
      .groups(id, ctrl.signal)
      .then((result) => {
        if (!ctrl.signal.aborted) setData(result);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted)
          setError(apiErrorMessage(err, t("library.loadFailed"), t));
      });
    return () => ctrl.abort();
  }, [id, t]);
  async function save(groupId: string, permission: LibraryRole | null) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setData(await libraryApi.changeGroup(id, groupId, permission));
      setGroup(undefined);
    } catch (err) {
      setError(apiErrorMessage(err, t("library.actionFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  const available =
    data?.groups.filter(
      (g) =>
        !data.grants.some(
          (row) => row.source_id === id && row.group_id === g.group_id,
        ),
    ) ?? [];
  return (
    <>
      <p>{t("libraryAccess.groupHint")}</p>
      {error && <Alert type="error" message={error} />}
      {!data ? (
        !error && <Spin />
      ) : (
        <>
          <div className={styles.shareControls}>
            <Select
              className={styles.groupPicker}
              showSearch
              optionFilterProp="label"
              value={group}
              onChange={setGroup}
              disabled={busy}
              aria-label={t("libraryAccess.pickGroup")}
              placeholder={t("libraryAccess.pickGroup")}
              notFoundContent={t("libraryAccess.noGroups")}
              options={available.map((g) => ({
                value: g.group_id,
                label: g.name,
              }))}
            />
            <Role
              label={t("library.permission")}
              disabled={busy}
              value={role}
              onChange={setRole}
            />
            <Button
              type="primary"
              disabled={!group || busy}
              onClick={() => group && void save(group, role)}
            >
              {t("libraryAccess.grant")}
            </Button>
          </div>
          <ul className={styles.shareList}>
            {data.grants.map((row) => (
              <li key={row.source_id + ":" + row.group_id}>
                <div>
                  <strong>{row.name}</strong>
                  {!row.enabled && <span>{t("libraryAccess.disabled")}</span>}
                  {row.source_id !== id && (
                    <span>
                      {t("libraryAccess.inherited", { name: row.source_name })}
                    </span>
                  )}
                </div>
                {row.source_id !== id ? (
                  <span>{t("library." + row.permission)}</span>
                ) : (
                  <>
                    <Role
                      label={t("libraryAccess.role", { name: row.name })}
                      value={row.permission}
                      disabled={busy || !row.enabled}
                      onChange={(v) => void save(row.group_id, v)}
                    />
                    <Popconfirm
                      title={t("libraryAccess.confirm", { name: row.name })}
                      onConfirm={() => save(row.group_id, null)}
                      okText={t("library.revoke")}
                      cancelText={t("common.cancel")}
                    >
                      <Button danger type="text" disabled={busy}>
                        {t("library.revoke")}
                      </Button>
                    </Popconfirm>
                  </>
                )}
              </li>
            ))}
            {!data.grants.length && <li>{t("libraryAccess.noGrants")}</li>}
          </ul>
        </>
      )}
    </>
  );
}

export function InvitationLink({ id, busy, setBusy }: Props) {
  const { t } = useTranslation();
  const zone = useServerTimezone();
  const [link, setLink] = useState<LibraryLink | null>();
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [days, setDays] = useState(7);
  const [role, setRole] = useState<LibraryRole>("viewer");
  useEffect(() => {
    const ctrl = new AbortController();
    void libraryApi
      .linkStatus(id, ctrl.signal)
      .then((result) => {
        if (ctrl.signal.aborted) return;
        setLink(result);
        setRole(result?.permission ?? "viewer");
      })
      .catch((err) => {
        if (!ctrl.signal.aborted)
          setError(apiErrorMessage(err, t("library.loadFailed"), t));
      });
    return () => ctrl.abort();
  }, [id, t]);
  async function update(revoke = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      if (revoke) {
        await libraryApi.revokeLink(id);
        setLink(null);
        setUrl("");
        return;
      }
      const result = await libraryApi.createLink(id, role, days);
      setLink(result);
      const href = new URL(
        (routerBasename() ?? "") +
          "/library/join/" +
          encodeURIComponent(id) +
          "#" +
          result.token,
        window.location.origin,
      ).href;
      setUrl(href);
    } catch (err) {
      setError(apiErrorMessage(err, t("library.actionFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={styles.linkPanel}>
      <p>{t("libraryAccess.linkHint")}</p>
      {error && <Alert type="error" message={error} />}
      {link === undefined ? (
        !error && <Spin />
      ) : (
        <>
          {link && (
            <div>
              <Tag>{t("library." + link.permission)}</Tag>
              {t(
                link.expires_at * 1000 <= Date.now()
                  ? "libraryAccess.expired"
                  : "libraryAccess.expires",
              )}{" "}
              {formatServerDateTime(link.expires_at, zone)}
            </div>
          )}
          {url && (
            <>
              <Space.Compact block>
                <Input
                  aria-label={t("libraryAccess.link")}
                  readOnly
                  value={url}
                  onFocus={(e) => e.target.select()}
                />
                <Button
                  disabled={busy}
                  icon={<Copy size={15} />}
                  onClick={async () => {
                    const ok = await copyText(url);
                    setCopied(ok);
                    setError(ok ? "" : t("common.copyFailed"));
                  }}
                >
                  {t(copied ? "libraryAccess.copied" : "libraryAccess.copy")}
                </Button>
              </Space.Compact>
              <small>{t("libraryAccess.once")}</small>
            </>
          )}
          <Space wrap>
            <Role
              label={t("library.permission")}
              value={role}
              onChange={setRole}
              disabled={busy}
            />
            <Select
              aria-label={t("libraryAccess.validity")}
              value={days}
              disabled={busy}
              onChange={setDays}
              options={[1, 7, 30].map((n) => ({
                value: n,
                label: t("libraryAccess.days", { days: n, count: n }),
              }))}
            />
            {link ? (
              <>
                <Popconfirm
                  title={t("libraryAccess.resetConfirm")}
                  onConfirm={() => update()}
                  okText={t("libraryAccess.reset")}
                  cancelText={t("common.cancel")}
                >
                  <Button type="primary" disabled={busy}>
                    {t("libraryAccess.reset")}
                  </Button>
                </Popconfirm>
                <Popconfirm
                  title={t("libraryAccess.revokeConfirm")}
                  onConfirm={() => update(true)}
                  okText={t("library.revoke")}
                  cancelText={t("common.cancel")}
                >
                  <Button danger disabled={busy}>
                    {t("libraryAccess.revoke")}
                  </Button>
                </Popconfirm>
              </>
            ) : (
              <Button
                type="primary"
                icon={<Link2 size={16} />}
                loading={busy}
                onClick={() => void update()}
              >
                {t("libraryAccess.create")}
              </Button>
            )}
          </Space>
        </>
      )}
    </div>
  );
}
