import { Alert, Button, Drawer, Select, Spin } from "antd";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { revisions, type History } from "../../api/modules/versions";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import { apiErrorMessage } from "../../utils/apiError";
import { MessageSquare } from "lucide-react";
import { CommentCount } from "./CommentIndex";
import Discussion from "./Discussion";

export default function DraftDiscussion({
  project,
  asset,
  name,
  version,
}: {
  project: string;
  asset: string;
  name: string;
  version?: string;
}) {
  const { t } = useTranslation(),
    zone = useServerTimezone();
  const [open, setOpen] = useState(false),
    [history, setHistory] = useState<History>(),
    [selected, setSelected] = useState<string>(),
    [error, setError] = useState<unknown>();
  useEffect(() => {
    if (!open) return;
    let active = true;
    void revisions(asset, project)
      .history()
      .then((h) => {
        if (!active) return;
        setHistory(h);
        setSelected(version ?? h.versions[0]?.version_id);
      })
      .catch((e) => {
        if (active) setError(e);
      });
    return () => {
      active = false;
    };
  }, [asset, project, version, open]);
  return (
    <>
      <Button
        type="link"
        icon={<MessageSquare size={15} />}
        size="small"
        onClick={() => {
          setError(undefined);
          setHistory(undefined);
          setSelected(undefined);
          setOpen(true);
        }}
      >
        {t("discussion.draft")}
        <CommentCount asset={asset} version={version} />
      </Button>
      {open && (
        <Drawer
          open
          width="100%"
          styles={{
            body: {
              padding: "12px 20px",
              display: "flex",
              flexDirection: "column",
            },
          }}
          title={t("discussion.draft") + " · " + name}
          onClose={() => setOpen(false)}
        >
          {error != null ? (
            <Alert
              type="error"
              message={apiErrorMessage(error, t("library.loadFailed"), t)}
            />
          ) : !history ? (
            <Spin />
          ) : (
            <>
              <Select
                style={{ width: "min(100%, 320px)", marginBottom: 12 }}
                aria-label={t("discussion.version")}
                disabled={!!version}
                value={selected}
                onChange={setSelected}
                options={history.versions.map((v) => ({
                  value: v.version_id,
                  label:
                    "V" +
                    v.revision +
                    " · " +
                    formatServerDateTime(v.created_at, zone),
                }))}
              />
              {selected && (
                <Discussion
                  key={selected}
                  review
                  project={project}
                  kind="version"
                  target={selected}
                />
              )}
            </>
          )}
        </Drawer>
      )}
    </>
  );
}
