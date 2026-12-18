import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Button, Checkbox, Input, Modal, Select, Space } from "antd";
import { FolderPlus, FileText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAgent } from "../../../context/AgentContext";
import { useCurrentUser } from "../../../hooks/useCurrentUser";
import {
  draftsApi,
  type DraftDetails,
  type DraftProject,
  type DraftReceipt,
} from "../../../api/modules/drafts";
import { apiErrorMessage } from "../../../utils/apiError";
import styles from "../index.module.less";

export function savedDraft(output: unknown): DraftReceipt | null {
  if (!output || typeof output !== "object") return null;
  const { status, body } = output as { status?: number; body?: DraftReceipt };
  return status === 201 &&
    body?.kind === "library_draft" &&
    typeof body.id === "string" &&
    typeof body.name === "string" &&
    (body.project_id === null || typeof body.project_id === "string")
    ? body
    : null;
}

export function DraftCard({ item }: { item: DraftReceipt }) {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const { agentId } = useParams();
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState<DraftDetails>();
  const [error, setError] = useState("");
  async function preview() {
    setOpen(true);
    setError("");
    setDetails(undefined);
    try {
      setDetails(await draftsApi.read(item));
    } catch (e) {
      setError(apiErrorMessage(e, t("library.actionFailed"), t));
    }
  }
  return (
    <>
      <Button
        type="link"
        icon={<FileText size={15} />}
        onClick={() => void preview()}
      >
        {item.name}
      </Button>
      <Modal
        open={open}
        title={item.name}
        onCancel={() => setOpen(false)}
        footer={
          details && user && agentId ? (
            <Button
              type="primary"
              onClick={() => {
                setOpen(false);
                navigate("/chat/" + agentId, {
                  state: {
                    newChat: true,
                    librarySources: {
                      userId: user.id,
                      sources: [
                        {
                          id: item.id,
                          name: details.title,
                          projectId: item.project_id,
                        },
                      ],
                    },
                  },
                });
              }}
            >
              {t("drafts.cite")}
            </Button>
          ) : null
        }
      >
        {error ? (
          <p role="alert">{error}</p>
        ) : details ? (
          <>
            {details.agent_id && details.thread_id && (
              <Button
                type="link"
                onClick={() => {
                  setOpen(false);
                  navigate(
                    "/chat/" +
                      encodeURIComponent(details.agent_id!) +
                      "/" +
                      encodeURIComponent(details.thread_id!),
                  );
                }}
              >
                {t("drafts.origin")}
              </Button>
            )}
            {details.sources.length > 0 && (
              <p>
                {t("drafts.sources")} ·{" "}
                {details.sources.map((s) => s.title).join(" · ")}
              </p>
            )}
            <div
              style={{
                whiteSpace: "pre-wrap",
                maxHeight: "50vh",
                overflow: "auto",
                overflowWrap: "anywhere",
              }}
            >
              {details.content}
            </div>
            {details.truncated && <p>{t("drafts.partial")}</p>}
          </>
        ) : (
          t("common.loading")
        )}
      </Modal>
    </>
  );
}

export function SaveReply({
  text,
  messageId,
  projectName,
}: {
  text: string;
  messageId: string;
  projectName: string;
}) {
  const { t } = useTranslation();
  const { threadId } = useParams();
  const { refresh } = useAgent();
  const [item, setItem] = useState<DraftReceipt>();
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [projects, setProjects] = useState<DraftProject[]>([]);
  const [dest, setDest] = useState("personal");
  const [project, setProject] = useState("");
  const [folder, setFolder] = useState("");
  const [format, setFormat] = useState<"md" | "txt" | "docx">("md");
  const [copy, setCopy] = useState(false);
  const disabled = !name?.trim() || (dest === "new" && !project.trim());
  function show() {
    setName(
      (text.match(/^#\s+(.+)$/m)?.[1] || projectName || text.split("\n")[0])
        .slice(0, 100)
        .replace(/[\\/]/g, "-"),
    );
    setDest("personal");
    setProject("");
    setFolder("");
    setFormat("md");
    setCopy(false);
    setError("");
    void draftsApi
      .projects()
      .then(setProjects)
      .catch((e) => setError(apiErrorMessage(e, t("library.actionFailed"), t)));
  }
  async function save() {
    if (!name || busy || disabled) return;
    setBusy(true);
    try {
      const saved = await draftsApi.save({
        title: name.trim(),
        content: text,
        format,
        thread_id: threadId,
        message_id: threadId ? messageId : undefined,
        folder,
        copy_on_conflict: copy,
        ...(dest === "new"
          ? { new_project: project.trim() }
          : dest === "personal"
          ? {}
          : { project_id: dest }),
      });
      setItem(saved);
      setName(null);
      if (dest === "new") void refresh({ force: true });
    } catch (e) {
      setError(apiErrorMessage(e, t("library.actionFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className={styles.msgActionBtn}
        type="button"
        title={t("library.importToLibrary")}
        aria-label={t("library.importToLibrary")}
        onClick={show}
      >
        <FolderPlus size={14} />
      </button>
      {item && <DraftCard item={item} />}
      {name !== null && (
        <Modal
          open
          title={t("library.importToLibrary")}
          okText={t("library.save")}
          cancelText={t("library.cancel")}
          onCancel={() => {
            if (!busy) setName(null);
          }}
          onOk={() => void save()}
          confirmLoading={busy}
          okButtonProps={{ disabled }}
        >
          <Space direction="vertical" style={{ width: "100%" }}>
            <Space.Compact block>
              <Input
                autoFocus
                value={name}
                maxLength={240}
                aria-label={t("library.name")}
                onChange={(e) => setName(e.target.value)}
                disabled={busy}
              />
              <Select
                aria-label={t("drafts.format")}
                style={{ width: 130 }}
                value={format}
                disabled={busy}
                onChange={setFormat}
                options={["md", "txt", "docx"].map((value) => ({
                  value,
                  label: "." + value,
                }))}
              />
            </Space.Compact>
            <Select
              aria-label={t("drafts.destination")}
              style={{ width: "100%" }}
              disabled={busy}
              value={dest}
              onChange={setDest}
              options={[
                { value: "personal", label: t("drafts.mine") },
                ...projects.map((p) => ({
                  value: p.id,
                  label: p.name,
                  disabled: !p.can_save,
                })),
                { value: "new", label: t("drafts.create") },
              ]}
            />
            {dest === "new" && (
              <Input
                placeholder={t("drafts.project")}
                aria-label={t("drafts.project")}
                maxLength={100}
                disabled={busy}
                value={project}
                onChange={(e) => setProject(e.target.value)}
              />
            )}
            {dest !== "personal" && <span>{t("drafts.visibility")}</span>}
            <Input
              placeholder={t("drafts.folder")}
              aria-label={t("drafts.folder")}
              disabled={busy}
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
            />
            <Checkbox
              disabled={busy}
              checked={copy}
              onChange={(e) => setCopy(e.target.checked)}
            >
              {t("drafts.copy")}
            </Checkbox>
            {error && <p role="alert">{error}</p>}
          </Space>
        </Modal>
      )}
    </>
  );
}
