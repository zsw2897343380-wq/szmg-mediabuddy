import { useRef, useState } from "react";
import {
  Button,
  Dropdown,
  Modal,
  Input,
  Select,
  Space,
  Alert,
  App,
} from "antd";
import { MoreHorizontal, Upload, FolderPlus } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  projectLibraryApi as api,
  type ProjectLibraryItem,
  type AssetFolder,
} from "../../api/modules/projectLibrary";
import { apiErrorMessage } from "../../utils/apiError";

export default function AssetActions({
  project,
  parent,
  node,
  changed,
}: {
  project: string;
  parent?: string;
  node?: ProjectLibraryItem;
  changed: () => void;
}) {
  const { t } = useTranslation(),
    { message } = App.useApp();
  const [action, setAction] = useState(""),
    [name, setName] = useState(""),
    [target, setTarget] = useState(""),
    [folders, setFolders] = useState<AssetFolder[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  async function begin(mode: string) {
    setError("");
    setName(node?.name || "");
    setTarget(parent || "");
    setAction(mode);
    if (mode === "move") {
      setBusy(true);
      setFolders([]);
      try {
        setFolders(await api.folders(project));
      } catch (e) {
        setError(apiErrorMessage(e, t("library.loadFailed"), t));
      } finally {
        setBusy(false);
      }
    }
  }
  async function save(file?: File) {
    setBusy(true);
    setError("");
    try {
      if (file) await api.upload(project, file, parent);
      else if (node && action === "remove") await api.remove(project, node.id);
      else await api.place(project, name.trim(), target || null, node?.id);
      setAction("");
      changed();
    } catch (e) {
      const msg = apiErrorMessage(e, t("library.actionFailed"), t);
      if (file) message.error(msg);
      else setError(msg);
    } finally {
      setBusy(false);
    }
  }
  const options = folders.flatMap((f) => {
    let path = f.name,
      cur: AssetFolder | undefined = f;
    while (cur) {
      if (cur.id === node?.id) return [];
      const id: string | null = cur.parent_id;
      cur = folders.find((a) => a.id === id);
      if (cur) path = cur.name + " / " + path;
    }
    return [{ value: f.id, label: path }];
  });
  return (
    <>
      {node ? (
        <Dropdown
          trigger={["click"]}
          menu={{
            items: ["move", "remove"].map((key) => ({
              key,
              label: t("projectWork." + key),
              danger: key === "remove",
            })),
            onClick: ({ key }) => void begin(key),
          }}
        >
          <Button
            size="small"
            disabled={busy}
            aria-label={t("projectWork.tools") + " " + node.name}
            icon={<MoreHorizontal size={16} />}
          />
        </Dropdown>
      ) : (
        <Space wrap>
          <Button
            icon={<FolderPlus size={15} />}
            disabled={busy}
            onClick={() => void begin("folder")}
          >
            {t("projectWork.folder")}
          </Button>
          <Button
            type="primary"
            icon={<Upload size={15} />}
            loading={busy}
            onClick={() => input.current?.click()}
          >
            {t("projectWork.upload")}
          </Button>
          <input
            hidden
            type="file"
            ref={input}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void save(file);
            }}
          />
        </Space>
      )}
      <Modal
        open={!!action}
        title={action ? t("projectWork." + action) : ""}
        okText={t("projectWork.save")}
        okButtonProps={{
          danger: action === "remove",
          disabled: busy || (action !== "remove" && !name.trim()),
        }}
        confirmLoading={busy}
        onCancel={() => !busy && setAction("")}
        onOk={() => void save()}
      >
        <Space direction="vertical" style={{ width: "100%" }}>
          {error && <Alert type="error" message={error} />}
          {action === "remove" ? (
            t("projectWork.danger", { name })
          ) : (
            <label>
              {t("projectWork.name")}
              <Input
                maxLength={255}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          {action === "move" && (
            <label>
              {t("projectWork.dest")}
              <Select
                style={{ width: "100%" }}
                value={target}
                onChange={setTarget}
                options={[
                  { value: "", label: t("projectWork.root") },
                  ...options,
                ]}
              />
            </label>
          )}
        </Space>
      </Modal>
    </>
  );
}
