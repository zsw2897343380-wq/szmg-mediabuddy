import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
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
  MessageSquarePlus,
  Clock3,
  Search,
  Plus,
  PanelLeft,
  ListChecks,
  Users,
  FolderClosed,
  FileText,
  Sheet,
  Presentation,
  CodeXml,
  Link2,
  Folder,
  FolderPlus,
  MoreHorizontal,
  Star,
  Trash2,
  RotateCcw,
  Upload,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../layouts/PageShell";
import {
  libraryApi,
  type LibraryItem,
  type LibraryListing,
  type LibraryView,
  type LibraryFileType,
  type LibraryUsage,
} from "../../api/modules/library";
import { uploadFile } from "../../api/modules/upload";
import { useAgent } from "../../context/AgentContext";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import { saveBlobAsFile } from "../../utils/saveBlobAsFile";
import { apiErrorMessage } from "../../utils/apiError";
import { maxReferences } from "../../utils/mediaReference";
import { setPendingPrefillAttachments } from "../Chat/hooks/chatStore";
import { inferKindFromNameAndMime } from "../Chat/utils/chatAttachments";
import ImportTree from "../../components/ImportTree";
import OrganizeFiles from "../../components/OrganizeFiles";
import LibrarySearch from "../../components/LibrarySearch";
import RevisionDialog from "../../components/RevisionDialog";
import LibraryPreview from "./LibraryPreview";
import LibraryShareDialog from "./LibraryShareDialog";
import LibraryMoveDialog from "./LibraryMoveDialog";
import LibraryArtifacts from "./LibraryArtifacts";
import LibraryGuide from "./LibraryGuide";
import styles from "./index.module.less";

type Dialog =
  | { action: "folder" }
  | { action: "space" }
  | {
      action: "document";
      format: "docx" | "pptx" | "xlsx" | "md" | "html" | "link";
    }
  | {
      action: "rename" | "delete" | "chat" | "restore" | "purge";
      item: LibraryItem;
      items?: LibraryItem[];
    };
const PAGE_SIZE = 50;
const EMPTY: LibraryListing = {
  items: [],
  total: 0,
  breadcrumbs: [],
  can_write: false,
};

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function LibraryPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { state } = useLocation();
  const projectId = state?.projectId;
  const joined: LibraryItem | undefined = state?.libraryInvitation;
  const [selected, setSelected] = useState<LibraryItem[]>([]);
  const { agents, setActiveAgent } = useAgent();
  const user = useCurrentUser();
  const timezone = useServerTimezone();
  const [parentId, setParentId] = useState<string | null>(
    joined?.kind === "folder" ? joined.id : null,
  );
  const [view, setView] = useState<LibraryView | "artifacts">(
    joined ? (joined.is_space ? "spaces" : "shared") : "recent",
  );
  const [fileType, setFileType] = useState<LibraryFileType>("all");
  const [sort, setSort] = useState<"name" | "updated" | "accessed">("accessed");
  const [collapsed, setCollapsed] = useState(false);
  const [searching, setSearching] = useState(false);
  const trash = view === "trash";
  const recent = ["recent", "favorites", "shared"].includes(view);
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
  const [documentContent, setDocumentContent] = useState("");
  const [shareItem, setShareItem] = useState<LibraryItem | null>(null);
  const [moveItem, setMoveItem] = useState<LibraryItem | null>(null);
  const [usage, setUsage] = useState<LibraryUsage | null>(null);
  const [usageError, setUsageError] = useState(false);
  const [asReference, setAsReference] = useState(false);
  const [agentId, setAgentId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [versionItem, setVersionItem] = useState<string>();
  const [preview, setPreview] = useState<LibraryItem | null>(
    joined?.kind === "file" ? joined : null,
  );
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
  const project = eligibleAgents.find(
    (agent) => agent.kind === "project" && agent.agent_id === projectId,
  );
  const refresh = () => setRevision((value) => value + 1);
  const describeError = (err: unknown) =>
    apiErrorMessage(err, t("library.actionFailed"), t);
  const canCreate =
    view !== "artifacts" &&
    !trash &&
    !loading &&
    !listError &&
    listing.can_write &&
    !search &&
    !(view === "spaces" && !parentId);
  const viewLabel = (key: LibraryView | "artifacts") =>
    t(
      `library.${
        {
          mine: "myFiles",
          recent: "recent",
          shared: "sharedWithMe",
          favorites: "favorites",
          spaces: "teamSpaces",
          trash: "trash",
          artifacts: "localArtifacts",
        }[key]
      }`,
    );

  useEffect(() => {
    const controller = new AbortController();
    setUsageError(false);
    void libraryApi
      .usage(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setUsage(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setUsageError(true);
      });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(query.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const controller = new AbortController();
    if (view === "artifacts") {
      setLoading(false);
      return () => controller.abort();
    }
    setLoading(true);
    setListError("");
    void libraryApi
      .list(
        {
          parent_id: parentId,
          q: search,
          view,
          file_type: fileType,
          sort,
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
  }, [parentId, view, fileType, sort, search, page, revision, t]);

  const browse = (id: string | null) => {
    setParentId(id);
    setQuery("");
    setSearch("");
    setPage(1);
  };
  const switchView = (next: LibraryView | "artifacts") => {
    setSearching(false);
    setView(next);
    if (next === "trash") setSelected([]);
    setFileType("all");
    setSort(next === "recent" ? "accessed" : "name");
    browse(null);
    setError("");
  };
  const revealCreated = (destination: string | null) => {
    setView(destination ? view : "mine");
    setFileType("all");
    browse(destination);
  };
  const openItem = (item: LibraryItem) => {
    void libraryApi
      .visit(item.id)
      .catch((err: unknown) => setError(describeError(err)));
    if (item.kind === "folder") {
      browse(item.id);
    } else setPreview(item);
  };
  const openDialog = (next: Dialog) => {
    setAsReference(false);
    setDialog(next);
    setDialogError("");
    setName(next.action === "rename" ? next.item.name : "");
    setDocumentContent("");
    setAgentId(next.action === "chat" ? project?.agent_id : undefined);
  };
  const download = async (item: LibraryItem) => {
    try {
      await saveBlobAsFile(
        await libraryApi.file(item.id, "attachment"),
        item.name,
      );
      refresh();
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
    if (!canCreate) return;
    const destination = parentId;
    setUploadProgress(0);
    setError("");
    let uploadedCount = 0;
    try {
      const entries = Array.from(files);
      for (let index = 0; index < entries.length; index++) {
        await libraryApi.upload(entries[index], destination, (percent) =>
          setUploadProgress(
            Math.round((index * 100 + percent) / entries.length),
          ),
        );
        uploadedCount++;
      }
    } catch (err) {
      setError(describeError(err));
    } finally {
      if (uploadedCount > 0) revealCreated(destination);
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
      if (dialog.action === "folder") {
        await libraryApi.createFolder(name.trim(), parentId);
        revealCreated(parentId);
      } else if (dialog.action === "space") {
        const space = await libraryApi.createSpace(name.trim());
        setView("spaces");
        setFileType("all");
        browse(space.id);
      } else if (dialog.action === "document") {
        const { format } = dialog;
        if (format === "md" || format === "html" || format === "link") {
          const link = documentContent.trim();
          if (
            format === "link" &&
            (!URL.canParse(link) ||
              !["http:", "https:"].includes(new URL(link).protocol))
          ) {
            setDialogError(t("library.invalidLink"));
            return;
          }
          const suffix = format === "html" ? ".html" : ".md";
          const filename =
            name.trim().toLowerCase().endsWith(suffix) ||
            (format === "md" && /\.txt$/i.test(name.trim()))
              ? name.trim()
              : name.trim() + suffix;
          await libraryApi.upload(
            new window.File(
              [
                format === "link"
                  ? "<" + new URL(link).href + ">"
                  : documentContent,
              ],
              filename,
              { type: format === "html" ? "text/html" : "text/markdown" },
            ),
            parentId,
          );
        } else await libraryApi.createDocument(name.trim(), parentId, format);
        revealCreated(parentId);
      } else if (dialog.action === "rename") {
        await libraryApi.update(dialog.item.id, { name: name.trim() });
        setSelected((old) =>
          old.map((item) =>
            item.id === dialog.item.id ? { ...item, name: name.trim() } : item,
          ),
        );
      } else if (dialog.action === "restore" || dialog.action === "purge") {
        await libraryApi[dialog.action](dialog.item.id);
      } else if (dialog.action === "delete") {
        await libraryApi.remove(dialog.item.id);
        setSelected((old) => old.filter((item) => item.id !== dialog.item.id));
      } else {
        if (
          !agentId ||
          !eligibleAgents.some((agent) => agent.agent_id === agentId)
        )
          return;
        if (asReference && user) {
          const sources = (dialog.items ?? [dialog.item]).map(
            ({ id, name }) => ({ id, name }),
          );
          setActiveAgent(agentId);
          navigate(`/chat/${encodeURIComponent(agentId)}`, {
            state: {
              newChat: true,
              librarySources: { userId: user.id, sources },
            },
          });
          setDialog(null);
          return;
        }
        const attachments = [];
        for (const item of dialog.items ?? [dialog.item]) {
          const blob = await libraryApi.file(item.id);
          const uploaded = await uploadFile(
            agentId,
            new window.File([blob], item.name, {
              type: item.mime_type,
            }),
          );
          attachments.push({
            url: uploaded.access_url || uploaded.url,
            filename: uploaded.filename,
            mediaType: uploaded.media_type,
            workspacePath: uploaded.path || uploaded.workspace_path,
            kind: inferKindFromNameAndMime(
              uploaded.media_type,
              uploaded.filename,
            ),
          });
        }
        setPendingPrefillAttachments(attachments, agentId);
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
    <PageShell title={t("library.title")} embedded fill>
      <div className={styles.layout} data-collapsed={collapsed}>
        {!collapsed && (
          <aside className={styles.sidebar} aria-label={t("library.views")}>
            <div className={styles.sideTitle}>
              {t("library.title")}
              <Button
                type="text"
                aria-label={t("library.search")}
                icon={<Search size={17} />}
                onClick={() => {
                  if (view === "artifacts") switchView("recent");
                  setSearching(!searching);
                  if (searching) setQuery("");
                }}
              />
            </div>
            <nav className={styles.navigation}>
              {(
                [
                  ["recent", Clock3],
                  ["artifacts", ListChecks],
                  ["mine", FolderClosed],
                  ["spaces", Users],
                  ["trash", Trash2],
                ] as const
              ).map(([key, Icon]) => (
                <button
                  type="button"
                  key={key}
                  aria-current={
                    (key === "recent" ? recent : view === key)
                      ? "page"
                      : undefined
                  }
                  onClick={() => switchView(key)}
                >
                  <Icon size={17} />
                  {key === "recent" ? t("library.home") : viewLabel(key)}
                </button>
              ))}
            </nav>
            <div className={styles.usage} aria-live="polite">
              <strong>{t("library.storageUsage")}</strong>
              {usageError ? (
                <Button type="link" onClick={refresh}>
                  {t("library.retryUsage")}
                </Button>
              ) : usage ? (
                <>
                  <span>{fileSize(usage.used_bytes)}</span>
                  <small>
                    {t("library.storageCount", {
                      files: usage.file_count,
                      folders: usage.folder_count,
                    })}
                  </small>
                </>
              ) : (
                <span>{t("library.loading")}</span>
              )}
            </div>
          </aside>
        )}
        <div
          className={styles.content}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) e.preventDefault();
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (canCreate) void upload(e.dataTransfer.files);
          }}
        >
          <div className={styles.toolbar}>
            <Button
              type="text"
              aria-label={t("library.toggleSidebar")}
              aria-expanded={!collapsed}
              icon={<PanelLeft size={18} />}
              onClick={() => setCollapsed(!collapsed)}
            />
            <h2 className={styles.sectionHeading}>
              {recent ? t("library.home") : viewLabel(view)}
            </h2>
            {view !== "artifacts" && (
              <div className={styles.controls}>
                {searching && (
                  <Input.Search
                    autoFocus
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
                )}
                <Select
                  aria-label={t("library.fileType")}
                  className={styles.filter}
                  value={fileType}
                  onChange={(value) => {
                    setFileType(value);
                    setPage(1);
                  }}
                  options={(
                    [
                      "all",
                      "folder",
                      "document",
                      "image",
                      "audio",
                      "video",
                      "other",
                    ] as const
                  ).map((value) => ({
                    value,
                    label: t(`library.type_${value}`),
                  }))}
                />
                {!trash && (
                  <Select
                    aria-label={t("library.sort")}
                    className={styles.filter}
                    value={sort}
                    onChange={(value) => {
                      setSort(value);
                      setPage(1);
                    }}
                    options={(["name", "updated", "accessed"] as const).map(
                      (value) => ({ value, label: t(`library.sort_${value}`) }),
                    )}
                  />
                )}
                {!trash && (
                  <div className={styles.toolbarActions}>
                    {canCreate && view === "mine" && (
                      <ImportTree parent={parentId ?? null} refresh={refresh} />
                    )}
                    {!loading &&
                      listing.current_folder?.can_share &&
                      listing.current_folder.id === parentId && (
                        <Button
                          icon={<Users size={16} />}
                          onClick={() =>
                            setShareItem(listing.current_folder ?? null)
                          }
                        >
                          {t("libraryAccess.manage")}
                        </Button>
                      )}
                    <LibrarySearch key={parentId || view} folder={parentId} />
                    {view === "spaces" && !parentId ? (
                      <Button
                        type="primary"
                        icon={<Plus size={16} />}
                        onClick={() => openDialog({ action: "space" })}
                      >
                        {t("library.newSpace")}
                      </Button>
                    ) : (
                      <Dropdown
                        trigger={["click"]}
                        disabled={!canCreate || uploadProgress !== null}
                        menu={{
                          items: [
                            ...(
                              [
                                ["docx", FileText, "#4478cc"],
                                ["xlsx", Sheet, "#299068"],
                                ["pptx", Presentation, "#d46745"],
                                ["md", File, "#6685ae"],
                                ["html", CodeXml, "#dc8b47"],
                              ] as const
                            ).map(([format, Icon, color]) => ({
                              key: format,
                              label: t("library." + format),
                              icon: <Icon size={16} color={color} />,
                              onClick: () =>
                                openDialog({ action: "document", format }),
                            })),
                            { type: "divider" },
                            {
                              key: "upload",
                              icon: <Upload size={16} />,
                              label: t("library.importFiles"),
                              onClick: () => input.current?.click(),
                            },
                            {
                              key: "link",
                              icon: <Link2 size={16} />,
                              label: t("library.link"),
                              onClick: () =>
                                openDialog({
                                  action: "document",
                                  format: "link",
                                }),
                            },
                            { type: "divider" },
                            {
                              key: "folder",
                              icon: <FolderPlus size={16} />,
                              label: t("library.newFolder"),
                              onClick: () => openDialog({ action: "folder" }),
                            },
                            {
                              key: "space",
                              icon: <Users size={16} />,
                              label: t("library.newSpace"),
                              onClick: () => openDialog({ action: "space" }),
                            },
                          ],
                        }}
                      >
                        <Button
                          type="primary"
                          disabled={!canCreate}
                          loading={uploadProgress !== null}
                          icon={<Plus size={16} />}
                        >
                          {t("library.create")}
                        </Button>
                      </Dropdown>
                    )}
                    <input
                      disabled={!canCreate}
                      ref={input}
                      type="file"
                      multiple
                      hidden
                      aria-label={t("library.upload")}
                      onChange={(event) => void upload(event.target.files)}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
          {(selected.length > 0 || project) && (
            <div className={styles.selection}>
              {project && (
                <Button
                  type="link"
                  onClick={() =>
                    navigate(
                      "/projects/" + encodeURIComponent(project.agent_id),
                    )
                  }
                >
                  {t("library.backToProject", { name: project.name })}
                </Button>
              )}
              {selected.length > 0 && (
                <>
                  <OrganizeFiles
                    items={selected}
                    refresh={() => {
                      setSelected([]);
                      refresh();
                    }}
                  />
                  <strong aria-live="polite">
                    {t("library.selectedCount", { count: selected.length })}
                  </strong>
                  <Button
                    type="primary"
                    size="small"
                    onClick={() =>
                      openDialog({
                        action: "chat",
                        item: selected[0],
                        items: selected,
                      })
                    }
                  >
                    {t("library.addToChat")}
                  </Button>
                  <Button
                    type="text"
                    size="small"
                    onClick={() => setSelected([])}
                  >
                    {t("library.clearSelection")}
                  </Button>
                  <div className={styles.selectedFiles}>
                    {selected.map((file) => (
                      <button
                        type="button"
                        key={file.id}
                        aria-label={t("library.deselect", { name: file.name })}
                        onClick={() =>
                          setSelected((old) =>
                            old.filter((entry) => entry.id !== file.id),
                          )
                        }
                      >
                        {file.name} ×
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          {view === "artifacts" ? (
            <LibraryArtifacts
              initialAgentId={project?.agent_id}
              onImported={(item) => {
                switchView("mine");
                refresh();
                setPreview(item);
              }}
            />
          ) : (
            <>
              {recent && !parentId && (
                <div className={styles.views}>
                  {(["recent", "shared", "favorites"] as const).map((key) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={key === view}
                      onClick={() => switchView(key)}
                    >
                      {viewLabel(key)}
                    </button>
                  ))}
                </div>
              )}
              {uploadProgress !== null && (
                <div className={styles.uploadProgress} role="status">
                  <span>{t("library.uploading")}</span>
                  <Progress percent={uploadProgress} size="small" />
                </div>
              )}
              {(parentId || search) && (
                <nav
                  className={styles.breadcrumbs}
                  aria-label={t("library.location")}
                >
                  <button type="button" onClick={() => browse(null)}>
                    {viewLabel(view)}
                  </button>
                  {search ? (
                    <span>/ {t("library.searchResults")}</span>
                  ) : (
                    listing.breadcrumbs.map((crumb) => (
                      <span key={crumb.id}>
                        /{" "}
                        <button
                          type="button"
                          onClick={() => browse(crumb.id)}
                          aria-current={
                            crumb.id === parentId ? "page" : undefined
                          }
                        >
                          {crumb.name}
                        </button>
                      </span>
                    ))
                  )}
                </nav>
              )}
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
                      <th scope="col" className={styles.ownerColumn}>
                        {t("library.owner")}
                      </th>
                      <th scope="col" className={styles.locationColumn}>
                        {t("library.location")}
                      </th>
                      <th scope="col" className={styles.sizeColumn}>
                        {t("library.size")}
                      </th>
                      <th scope="col" className={styles.dateColumn}>
                        {t(
                          trash
                            ? "library.deletedAt"
                            : sort === "accessed"
                            ? "library.accessed"
                            : "library.modified",
                        )}
                      </th>
                      <th scope="col">
                        <span className={styles.srOnly}>
                          {t("library.actions")}
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {!loading &&
                      !listError &&
                      listing.items.map((item) => (
                        <tr key={item.id}>
                          <th scope="row" className={styles.nameCell}>
                            <div className={styles.entry}>
                              {!trash && item.kind === "file" && (
                                <input
                                  type="checkbox"
                                  aria-label={t("library.selectFile", {
                                    name: item.name,
                                  })}
                                  checked={selected.some(
                                    (file) => file.id === item.id,
                                  )}
                                  onChange={(event) => {
                                    const checked = event.target.checked;
                                    setSelected((old) =>
                                      checked
                                        ? [...old, item]
                                        : old.filter(
                                            (file) => file.id !== item.id,
                                          ),
                                    );
                                  }}
                                />
                              )}
                              <button
                                type="button"
                                disabled={trash}
                                className={styles.fileName}
                                onClick={() => openItem(item)}
                              >
                                {item.kind === "folder" ? (
                                  <Folder
                                    size={20}
                                    color="#daa345"
                                    fill="#f6c86b"
                                  />
                                ) : /\.xlsx?$/i.test(item.name) ? (
                                  <Sheet size={20} stroke="#299068" />
                                ) : /\.pptx?$/i.test(item.name) ? (
                                  <Presentation size={20} stroke="#d46745" />
                                ) : (
                                  <FileText size={20} stroke="#4478cc" />
                                )}
                                <span title={item.name}>{item.name}</span>
                              </button>
                              {!trash && item.is_space && item.can_share && (
                                <Button
                                  type="text"
                                  size="small"
                                  icon={<Users size={15} />}
                                  aria-label={
                                    t("libraryAccess.manage") + " " + item.name
                                  }
                                  onClick={() => setShareItem(item)}
                                >
                                  {t("libraryAccess.manage")}
                                </Button>
                              )}
                              {!trash && item.kind === "file" && (
                                <button
                                  type="button"
                                  className={styles.quickChat}
                                  title={t("library.addToChat")}
                                  aria-label={
                                    t("library.addToChat") + " " + item.name
                                  }
                                  onClick={() =>
                                    openDialog({ action: "chat", item })
                                  }
                                >
                                  <MessageSquarePlus size={16} />
                                </button>
                              )}
                            </div>
                          </th>
                          <td
                            className={styles.ownerColumn}
                            data-label={t("library.owner")}
                            title={item.owner_name}
                          >
                            {item.owner_name}
                          </td>
                          <td
                            className={styles.locationColumn}
                            data-label={t("library.location")}
                            title={item.parent_name}
                          >
                            {item.parent_name || t("library.rootFolder")}
                          </td>
                          <td
                            className={styles.sizeColumn}
                            data-label={t("library.size")}
                          >
                            {item.kind === "folder"
                              ? t("library.folder")
                              : fileSize(item.size_bytes)}
                          </td>
                          <td
                            className={styles.dateColumn}
                            data-label={t(
                              trash
                                ? "library.deletedAt"
                                : sort === "accessed"
                                ? "library.accessed"
                                : "library.modified",
                            )}
                          >
                            {trash && item.deleted_at
                              ? formatServerDateTime(item.deleted_at, timezone)
                              : sort === "accessed"
                              ? item.accessed_at
                                ? formatServerDateTime(
                                    item.accessed_at,
                                    timezone,
                                  )
                                : "—"
                              : formatServerDateTime(item.updated_at, timezone)}
                          </td>
                          <td>
                            <div className={styles.rowActions}>
                              {trash ? (
                                <>
                                  <Button
                                    type="text"
                                    title={t("library.restore")}
                                    aria-label={t("library.restoreItem", {
                                      name: item.name,
                                    })}
                                    icon={<RotateCcw size={17} />}
                                    onClick={() =>
                                      openDialog({ action: "restore", item })
                                    }
                                  />
                                  <Button
                                    type="text"
                                    danger
                                    title={t("library.purge")}
                                    aria-label={t("library.purgeItem", {
                                      name: item.name,
                                    })}
                                    icon={<Trash2 size={17} />}
                                    onClick={() =>
                                      openDialog({ action: "purge", item })
                                    }
                                  />
                                </>
                              ) : (
                                <>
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
                                      fill={
                                        item.favorite ? "currentColor" : "none"
                                      }
                                    />
                                  </button>
                                  <Dropdown
                                    trigger={["click"]}
                                    menu={{
                                      items: [
                                        ...(item.kind === "file"
                                          ? [
                                              {
                                                key: "versions",
                                                label: t("revision.history"),
                                              },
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
                                        ...(item.can_edit
                                          ? [
                                              {
                                                key: "rename",
                                                label: t("library.rename"),
                                              },
                                            ]
                                          : []),
                                        ...(item.can_share || item.can_manage
                                          ? [
                                              {
                                                key: "share",
                                                label: t("library.share"),
                                              },
                                              ...(item.can_manage &&
                                              !item.is_space
                                                ? [
                                                    {
                                                      key: "move",
                                                      label: t("library.move"),
                                                    },
                                                  ]
                                                : []),
                                            ]
                                          : []),
                                        ...(item.can_delete
                                          ? [
                                              {
                                                key: "delete",
                                                label: t("library.delete"),
                                                danger: true,
                                              },
                                            ]
                                          : []),
                                      ],
                                      onClick: ({ key }) => {
                                        if (key === "versions")
                                          setVersionItem(item.id);
                                        else if (key === "download")
                                          void download(item);
                                        else if (key === "share")
                                          setShareItem(item);
                                        else if (key === "move")
                                          setMoveItem(item);
                                        else
                                          openDialog({
                                            action: key as
                                              | "chat"
                                              | "rename"
                                              | "delete",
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
                                </>
                              )}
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
                        search || view !== "mine"
                          ? "library.noResults"
                          : "library.emptyTitle",
                      )}
                    </h3>
                    <p>
                      {t(
                        search || view !== "mine"
                          ? "library.noResultsHint"
                          : "library.emptyHint",
                      )}
                    </p>
                    {canCreate && (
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
            </>
          )}
          {recent && !parentId && (
            <LibraryGuide key={user?.id ?? "guest"} onBrowse={switchView} />
          )}
        </div>
      </div>
      {versionItem && (
        <RevisionDialog
          id={versionItem}
          changed={refresh}
          close={() => setVersionItem(undefined)}
        />
      )}
      {shareItem && (
        <LibraryShareDialog
          key={shareItem.id}
          item={shareItem}
          onClose={() => {
            setShareItem(null);
            refresh();
          }}
        />
      )}
      {moveItem && (
        <LibraryMoveDialog
          key={moveItem.id}
          item={moveItem}
          onClose={() => setMoveItem(null)}
          onMoved={() => {
            setMoveItem(null);
            refresh();
          }}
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
                    : dialog.action === "space"
                    ? "newSpace"
                    : dialog.action === "document"
                    ? dialog.format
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
          danger: dialog?.action === "delete" || dialog?.action === "purge",
          disabled:
            dialog?.action === "chat"
              ? !agentId
              : dialog?.action === "folder" ||
                dialog?.action === "rename" ||
                dialog?.action === "space" ||
                dialog?.action === "document"
              ? !name.trim()
              : false,
        }}
        okText={t(
          dialog?.action === "restore" || dialog?.action === "purge"
            ? `library.${dialog.action}`
            : dialog?.action === "delete"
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
        {(dialog?.action === "folder" ||
          dialog?.action === "rename" ||
          dialog?.action === "space" ||
          dialog?.action === "document") && (
          <div className={styles.field}>
            <label htmlFor="library-item-name">{t("library.name")}</label>
            <Input
              id="library-item-name"
              autoFocus
              disabled={busy}
              value={name}
              maxLength={255}
              onChange={(event) => setName(event.target.value)}
              onPressEnter={() => {
                if (name.trim()) void submitDialog();
              }}
            />
          </div>
        )}
        {dialog?.action === "document" &&
          ["md", "html", "link"].includes(dialog.format) && (
            <div className={styles.field}>
              <label htmlFor="library-document-content">
                {t(
                  dialog.format === "link"
                    ? "library.url"
                    : "library.documentContent",
                )}
              </label>
              <Input.TextArea
                id="library-document-content"
                value={documentContent}
                onChange={(event) => setDocumentContent(event.target.value)}
                rows={10}
                disabled={busy}
              />
              {dialog.format === "md" && <p>{t("library.documentHint")}</p>}
              {dialog.format === "link" && <p>{t("library.linkHint")}</p>}
            </div>
          )}
        {(dialog?.action === "restore" || dialog?.action === "purge") && (
          <p>
            {t(`library.${dialog.action}Confirm`, { name: dialog.item.name })}
          </p>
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
            <p>
              {t(asReference ? "library.referenceHint" : "library.chatHint", {
                name:
                  dialog.items?.map((file) => file.name).join("、") ??
                  dialog.item.name,
              })}
            </p>
            {(dialog.items ?? [dialog.item]).length <= maxReferences &&
              (dialog.items ?? [dialog.item]).every(
                (item) =>
                  /\.(txt|md|markdown|rst|csv|tsv|jsonl?|ya?ml|html?|pdf|docx|xlsx|pptx)$/i.test(
                    item.name,
                  ) && item.size_bytes <= 10 * 1024 * 1024,
              ) && (
                <Checkbox
                  checked={asReference}
                  disabled={busy}
                  onChange={(event) => setAsReference(event.target.checked)}
                >
                  {t("library.asReference")}
                </Checkbox>
              )}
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
        onCancel={() => {
          setPreview(null);
          refresh();
        }}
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
