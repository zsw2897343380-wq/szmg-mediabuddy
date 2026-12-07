import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Dropdown,
  Input,
  Modal,
  Pagination,
  Progress,
  Select,
  Spin,
} from "antd";
import {
  File,
  Folder,
  FolderPlus,
  MoreHorizontal,
  Star,
  Upload,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import PageShell from "../../layouts/PageShell";
import {
  libraryApi,
  type LibraryItem,
  type LibraryListing,
} from "../../api/modules/library";
import { uploadFile } from "../../api/modules/upload";
import { useAgent } from "../../context/AgentContext";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import { saveBlobAsFile } from "../../utils/saveBlobAsFile";
import { apiErrorMessage } from "../../utils/apiError";
import { setPendingPrefillAttachments } from "../Chat/hooks/chatStore";
import { inferKindFromNameAndMime } from "../Chat/utils/chatAttachments";
import LibraryPreview from "./LibraryPreview";
import styles from "./index.module.less";

type Dialog =
  | { action: "folder" }
  | { action: "rename" | "delete" | "chat"; item: LibraryItem };
const PAGE_SIZE = 50;
const EMPTY: LibraryListing = { items: [], total: 0, breadcrumbs: [] };

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function LibraryPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { agents, setActiveAgent } = useAgent();
  const user = useCurrentUser();
  const timezone = useServerTimezone();
  const [parentId, setParentId] = useState<string | null>(null);
  const [favorite, setFavorite] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [listing, setListing] = useState<LibraryListing>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [listError, setListError] = useState("");
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [name, setName] = useState("");
  const [agentId, setAgentId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [preview, setPreview] = useState<LibraryItem | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const mutationLock = useRef(false);
  const eligibleAgents = useMemo(
    () =>
      agents.filter(
        (agent) =>
          !agent.bridge &&
          agent.state === "running" &&
          (agent.is_owner === true ||
            (user != null && agent.user_id === user.id)),
      ),
    [agents, user],
  );
  const refresh = () => setRevision((value) => value + 1);
  const describeError = (err: unknown) =>
    apiErrorMessage(err, t("library.actionFailed"), t);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(query.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setListError("");
    void libraryApi
      .list(
        {
          parent_id: parentId,
          q: search,
          favorite: favorite || undefined,
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        },
        controller.signal,
      )
      .then((result) => {
        if (controller.signal.aborted) return;
        if (page > 1 && result.items.length === 0) {
          setPage((value) => value - 1);
          return;
        }
        setListing(result);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted)
          setListError(apiErrorMessage(err, t("library.loadFailed"), t));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [parentId, favorite, search, page, revision, t]);

  const browse = (id: string | null) => {
    setParentId(id);
    setQuery("");
    setSearch("");
    setFavorite(false);
    setPage(1);
  };
  const openDialog = (next: Dialog) => {
    setDialog(next);
    setDialogError("");
    setName(next.action === "rename" ? next.item.name : "");
    setAgentId(undefined);
  };
  const download = async (item: LibraryItem) => {
    try {
      await saveBlobAsFile(
        await libraryApi.file(item.id, "attachment"),
        item.name,
      );
    } catch (err) {
      setError(describeError(err));
    }
  };
  const toggleFavorite = async (item: LibraryItem) => {
    if (mutationLock.current) return;
    mutationLock.current = true;
    try {
      await libraryApi.update(item.id, { favorite: !item.favorite });
      refresh();
    } catch (err) {
      setError(describeError(err));
    } finally {
      mutationLock.current = false;
    }
  };
  const upload = async (files: FileList | null) => {
    if (!files?.length || uploadProgress !== null) return;
    const destination = search || favorite ? null : parentId;
    setUploadProgress(0);
    setError("");
    try {
      const entries = Array.from(files);
      for (let index = 0; index < entries.length; index++) {
        await libraryApi.upload(entries[index], destination, (percent) =>
          setUploadProgress(
            Math.round((index * 100 + percent) / entries.length),
          ),
        );
      }
      browse(destination);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setUploadProgress(null);
      if (input.current) input.current.value = "";
      refresh();
    }
  };
  const submitDialog = async () => {
    if (!dialog || busy) return;
    setBusy(true);
    setDialogError("");
    try {
      if (dialog.action === "folder")
        await libraryApi.createFolder(name.trim(), parentId);
      else if (dialog.action === "rename")
        await libraryApi.update(dialog.item.id, { name: name.trim() });
      else if (dialog.action === "delete")
        await libraryApi.remove(dialog.item.id);
      else {
        if (
          !agentId ||
          !eligibleAgents.some((agent) => agent.agent_id === agentId)
        )
          return;
        const blob = await libraryApi.file(dialog.item.id);
        const uploaded = await uploadFile(
          agentId,
          new window.File([blob], dialog.item.name, {
            type: dialog.item.mime_type,
          }),
        );
        setPendingPrefillAttachments(
          [
            {
              url: uploaded.access_url || uploaded.url,
              filename: uploaded.filename,
              mediaType: uploaded.media_type,
              workspacePath: uploaded.path || uploaded.workspace_path,
              kind: inferKindFromNameAndMime(
                uploaded.media_type,
                uploaded.filename,
              ),
            },
          ],
          agentId,
        );
        setActiveAgent(agentId);
        navigate(`/chat/${encodeURIComponent(agentId)}`, {
          state: { newChat: true },
        });
      }
      setDialog(null);
      refresh();
    } catch (err) {
      setDialogError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell title={t("library.title")} subtitle={t("library.subtitle")}>
      <div className={styles.toolbar}>
        <div className={styles.views} aria-label={t("library.views")}>
          <button
            type="button"
            aria-pressed={!favorite}
            onClick={() => browse(null)}
          >
            {t("library.myFiles")}
          </button>
          <button
            type="button"
            aria-pressed={favorite}
            onClick={() => {
              setFavorite(true);
              setParentId(null);
              setPage(1);
            }}
          >
            {t("library.favorites")}
          </button>
        </div>
        <Input.Search
          className={styles.search}
          allowClear
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("library.search")}
          aria-label={t("library.search")}
          onSearch={() => {
            setSearch(query.trim());
            setPage(1);
          }}
        />
        <div className={styles.toolbarActions}>
          <Button
            icon={<FolderPlus size={16} />}
            disabled={!!search || favorite || uploadProgress !== null}
            onClick={() => openDialog({ action: "folder" })}
          >
            {t("library.newFolder")}
          </Button>
          <Button
            type="primary"
            icon={<Upload size={16} />}
            loading={uploadProgress !== null}
            onClick={() => input.current?.click()}
          >
            {t("library.upload")}
          </Button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            aria-label={t("library.upload")}
            onChange={(event) => void upload(event.target.files)}
          />
        </div>
      </div>
      {uploadProgress !== null && (
        <div className={styles.uploadProgress} role="status">
          <span>{t("library.uploading")}</span>
          <Progress percent={uploadProgress} size="small" />
        </div>
      )}
      <nav className={styles.breadcrumbs} aria-label={t("library.location")}>
        <button type="button" onClick={() => browse(null)}>
          {t("library.myFiles")}
        </button>
        {search || favorite ? (
          <span>
            / {search ? t("library.searchResults") : t("library.favorites")}
          </span>
        ) : (
          listing.breadcrumbs.map((crumb) => (
            <span key={crumb.id}>
              /{" "}
              <button
                type="button"
                onClick={() => browse(crumb.id)}
                aria-current={crumb.id === parentId ? "page" : undefined}
              >
                {crumb.name}
              </button>
            </span>
          ))
        )}
      </nav>
      {(error || listError) && (
        <Alert
          type="error"
          showIcon
          message={error || listError}
          className={styles.error}
          action={
            <Button
              size="small"
              onClick={() => {
                setError("");
                refresh();
              }}
            >
              {t("library.retry")}
            </Button>
          }
        />
      )}
      <div
        className={styles.fileRegion}
        role="region"
        aria-label={t("library.fileList")}
        aria-busy={loading}
        tabIndex={0}
      >
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t("library.name")}</th>
              <th scope="col" className={styles.sizeColumn}>
                {t("library.size")}
              </th>
              <th scope="col" className={styles.dateColumn}>
                {t("library.modified")}
              </th>
              <th scope="col">
                <span className={styles.srOnly}>{t("library.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {!loading &&
              !listError &&
              listing.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <button
                      type="button"
                      className={styles.fileName}
                      onClick={() =>
                        item.kind === "folder"
                          ? browse(item.id)
                          : setPreview(item)
                      }
                    >
                      {item.kind === "folder" ? (
                        <Folder size={20} />
                      ) : (
                        <File size={20} />
                      )}
                      <span>{item.name}</span>
                    </button>
                  </td>
                  <td className={styles.sizeColumn}>
                    {item.kind === "folder"
                      ? t("library.folder")
                      : fileSize(item.size_bytes)}
                  </td>
                  <td className={styles.dateColumn}>
                    {formatServerDateTime(item.updated_at, timezone)}
                  </td>
                  <td>
                    <div className={styles.rowActions}>
                      <button
                        type="button"
                        className={styles.iconButton}
                        aria-label={t(
                          item.favorite
                            ? "library.unfavoriteItem"
                            : "library.favoriteItem",
                          { name: item.name },
                        )}
                        aria-pressed={item.favorite}
                        onClick={() => void toggleFavorite(item)}
                      >
                        <Star
                          size={17}
                          fill={item.favorite ? "currentColor" : "none"}
                        />
                      </button>
                      <Dropdown
                        trigger={["click"]}
                        menu={{
                          items: [
                            ...(item.kind === "file"
                              ? [
                                  {
                                    key: "chat",
                                    label: t("library.addToChat"),
                                  },
                                  {
                                    key: "download",
                                    label: t("library.download"),
                                  },
                                ]
                              : []),
                            { key: "rename", label: t("library.rename") },
                            {
                              key: "delete",
                              label: t("library.delete"),
                              danger: true,
                            },
                          ],
                          onClick: ({ key }) => {
                            if (key === "download") void download(item);
                            else
                              openDialog({
                                action: key as "chat" | "rename" | "delete",
                                item,
                              });
                          },
                        }}
                      >
                        <button
                          type="button"
                          className={styles.iconButton}
                          aria-label={t("library.itemActions", {
                            name: item.name,
                          })}
                        >
                          <MoreHorizontal size={19} />
                        </button>
                      </Dropdown>
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        {loading ? (
          <div className={styles.empty}>
            <Spin />
            <p>{t("library.loading")}</p>
          </div>
        ) : !listing.items.length && !error && !listError ? (
          <div className={styles.empty}>
            <Folder size={32} />
            <h3>
              {t(
                search || favorite ? "library.noResults" : "library.emptyTitle",
              )}
            </h3>
            <p>
              {t(
                search || favorite
                  ? "library.noResultsHint"
                  : "library.emptyHint",
              )}
            </p>
            {!search && !favorite && (
              <Button onClick={() => input.current?.click()}>
                {t("library.upload")}
              </Button>
            )}
          </div>
        ) : null}
      </div>
      {listing.total > PAGE_SIZE && (
        <Pagination
          className={styles.pagination}
          current={page}
          pageSize={PAGE_SIZE}
          total={listing.total}
          showSizeChanger={false}
          onChange={setPage}
        />
      )}
      <Modal
        open={dialog !== null}
        title={
          dialog
            ? t(
                `library.${
                  dialog.action === "folder"
                    ? "newFolder"
                    : dialog.action === "chat"
                    ? "addToChat"
                    : dialog.action
                }`,
              )
            : ""
        }
        onCancel={() => {
          if (!busy) setDialog(null);
        }}
        onOk={() => void submitDialog()}
        confirmLoading={busy}
        closable={!busy}
        maskClosable={!busy}
        keyboard={!busy}
        cancelButtonProps={{ disabled: busy }}
        okButtonProps={{
          danger: dialog?.action === "delete",
          disabled:
            dialog?.action === "chat"
              ? !agentId
              : dialog?.action === "folder" || dialog?.action === "rename"
              ? !name.trim()
              : false,
        }}
        okText={t(
          dialog?.action === "delete"
            ? "library.delete"
            : dialog?.action === "chat"
            ? "library.addToChat"
            : "library.save",
        )}
        cancelText={t("library.cancel")}
      >
        {dialogError && (
          <Alert type="error" message={dialogError} className={styles.error} />
        )}
        {(dialog?.action === "folder" || dialog?.action === "rename") && (
          <div className={styles.field}>
            <label htmlFor="library-item-name">{t("library.name")}</label>
            <Input
              id="library-item-name"
              autoFocus
              value={name}
              maxLength={255}
              onChange={(event) => setName(event.target.value)}
              onPressEnter={() => {
                if (name.trim()) void submitDialog();
              }}
            />
          </div>
        )}
        {dialog?.action === "delete" && (
          <p>
            {t(
              dialog.item.kind === "folder"
                ? "library.deleteFolderConfirm"
                : "library.deleteFileConfirm",
              { name: dialog.item.name },
            )}
          </p>
        )}
        {dialog?.action === "chat" && (
          <div className={styles.field}>
            <p>{t("library.chatHint", { name: dialog.item.name })}</p>
            <label htmlFor="library-chat-agent">
              {t("library.chooseAgent")}
            </label>
            <Select
              id="library-chat-agent"
              value={agentId}
              onChange={setAgentId}
              placeholder={t("library.chooseAgent")}
              options={eligibleAgents.map((agent) => ({
                value: agent.agent_id,
                label: agent.name,
              }))}
            />
            {!eligibleAgents.length && (
              <Alert type="info" message={t("library.noAgents")} />
            )}
          </div>
        )}
      </Modal>
      <Modal
        open={preview !== null}
        title={preview?.name}
        width={960}
        onCancel={() => setPreview(null)}
        footer={
          preview ? (
            <>
              <Button onClick={() => void download(preview)}>
                {t("library.download")}
              </Button>
              <Button
                type="primary"
                onClick={() => {
                  openDialog({ action: "chat", item: preview });
                  setPreview(null);
                }}
              >
                {t("library.addToChat")}
              </Button>
            </>
          ) : null
        }
        destroyOnClose
      >
        {preview && (
          <LibraryPreview
            key={preview.id}
            item={preview}
            onDownload={() => download(preview)}
          />
        )}
      </Modal>
    </PageShell>
  );
}
