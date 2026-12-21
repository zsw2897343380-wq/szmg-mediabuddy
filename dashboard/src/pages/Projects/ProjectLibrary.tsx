import { PreviewLine } from "./CommentIndex";
import { useComments } from "./useComments";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import AssetActions from "./AssetActions";
import LibrarySearch from "../../components/LibrarySearch";
import DraftDiscussion from "./DraftDiscussion";
import RevisionDialog from "../../components/RevisionDialog";
import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Pagination,
  Popconfirm,
  Spin,
  Input,
  Select,
  Empty,
  App,
} from "antd";
import {
  ArrowLeft,
  FileText,
  Folder,
  Plus,
  Search,
  Link2,
  Files,
  RefreshCw,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { libraryApi } from "../../api/modules/library";
import {
  projectLibraryApi,
  type ProjectLibraryItem,
} from "../../api/modules/projectLibrary";
import { apiErrorMessage } from "../../utils/apiError";
import { saveBlobAsFile } from "../../utils/saveBlobAsFile";
import styles from "./ProjectWorkbench.module.less";

const pageSize = 20;

export default function ProjectLibrary({
  projectId,
  readOnly,
  onReference,
}: {
  projectId: string;
  readOnly: boolean;
  onReference?: (item: ProjectLibraryItem) => void;
}) {
  const { t } = useTranslation();
  const { rows: previews } = useComments();
  const { message } = App.useApp();
  const zone = useServerTimezone();
  const [query, setQuery] = useState(""),
    [source, setSource] = useState("all"),
    [sort, setSort] = useState("name");
  const [picking, setPicking] = useState(false);
  const [path, setPath] = useState<ProjectLibraryItem[]>([]);
  const parent = path[path.length - 1];
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [listing, setListing] = useState<{
    items: (ProjectLibraryItem & { can_manage?: boolean })[];
    total: number;
    canManage: boolean;
  }>();
  const [versionItem, setVersionItem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ cause: unknown }>();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setListing(undefined);
    setError(undefined);
    async function load() {
      if (picking) {
        const { items, total } = await libraryApi.list(
          {
            view: "mine",
            q: query.trim() || undefined,
            sort: sort === "updated" ? "updated" : "name",
            parent_id: parent?.id,
            limit: pageSize,
            offset: (page - 1) * pageSize,
          },
          signal,
        );
        if (!signal.aborted) setListing({ items, total, canManage: false });
      } else {
        const { items, can_manage } = await projectLibraryApi.list(
          projectId,
          parent?.id,
          signal,
        );
        if (!signal.aborted)
          setListing({ items, total: items.length, canManage: can_manage });
      }
    }
    const timer = window.setTimeout(
      () =>
        void load().catch((err: unknown) => {
          if (!signal.aborted) setError({ cause: err });
        }),
      picking && query ? 200 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    projectId,
    picking,
    parent,
    page,
    revision,
    picking ? query : "",
    picking ? sort : "",
  ]);

  function navigate(next: ProjectLibraryItem[], pick = picking) {
    setQuery("");
    setSource("all");
    setPath(next);
    setPage(1);
    setPicking(pick);
  }

  async function act(
    action: "submit" | "bind" | "unbind" | "download",
    item: ProjectLibraryItem,
  ) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      if (action === "download") {
        await saveBlobAsFile(
          await projectLibraryApi.download(projectId, item.id),
          item.name,
        );
      } else {
        await projectLibraryApi[action](projectId, item.id);
        message?.success?.(t("sharedAssets." + action));
        if (picking) navigate([], false);
        else setRevision((n) => n + 1);
      }
    } catch (err) {
      setError({ cause: err });
    } finally {
      setBusy(false);
    }
  }

  const items = listing?.items ?? [];
  const visible = picking
    ? items
    : items
        .filter(
          (item) =>
            (source === "all" ||
              !!item.project_owned === (source === "owned")) &&
            item.name.toLowerCase().includes(query.trim().toLowerCase()),
        )
        .sort(
          (a, b) =>
            Number(b.kind === "folder") - Number(a.kind === "folder") ||
            (sort === "updated"
              ? b.updated_at - a.updated_at
              : a.name.localeCompare(b.name, undefined, { numeric: true })),
        );
  return (
    <section className={styles.linkedLibrary}>
      <div className={styles.assetHeading}>
        <div>
          <h2>{t(picking ? "mediaReference.mine" : "projectLibrary.title")}</h2>
          <p>{t(picking ? "projectLibrary.warning" : "projectLibrary.hint")}</p>
        </div>
        <div className={styles.sharedActions}>
          {!picking && <LibrarySearch key={projectId} project={projectId} />}
          {!picking &&
            !readOnly &&
            listing?.canManage &&
            (!parent || parent.project_owned) && (
              <AssetActions
                project={projectId}
                parent={parent?.id}
                changed={() => setRevision((n) => n + 1)}
              />
            )}
          {picking ? (
            <Button disabled={busy} onClick={() => navigate([], false)}>
              {t("library.cancel")}
            </Button>
          ) : (
            !readOnly &&
            listing?.canManage &&
            !parent && (
              <Button
                disabled={busy}
                icon={<Plus size={15} />}
                onClick={() => navigate([], true)}
              >
                {t("projectLibrary.choose")}
              </Button>
            )
          )}
        </div>
      </div>
      {picking && (
        <Alert type="info" showIcon message={t("sharedAssets.explain")} />
      )}
      <div className={styles.filters}>
        {!picking && !parent && (
          <div className={styles.sources}>
            {["all", "owned", "linked"].map((key) => (
              <button
                type="button"
                key={key}
                aria-pressed={source === key}
                onClick={() => setSource(key)}
              >
                {t("sharedAssets." + key)}{" "}
                <small>
                  {key === "all"
                    ? items.length
                    : items.filter(
                        (x) => !!x.project_owned === (key === "owned"),
                      ).length}
                </small>
              </button>
            ))}
          </div>
        )}
        <Input
          allowClear
          prefix={<Search size={15} />}
          aria-label={t("sharedAssets.search")}
          placeholder={t("sharedAssets.search")}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
        />
        <Select
          aria-label={t("sharedAssets.sort")}
          value={sort}
          onChange={(v) => {
            setSort(v);
            setPage(1);
          }}
          options={["name", "updated"].map((value) => ({
            value,
            label: t("sharedAssets." + value),
          }))}
        />
        <Button
          aria-label={t("discussion.refresh")}
          icon={<RefreshCw size={15} />}
          disabled={busy}
          onClick={() => setRevision((n) => n + 1)}
        />
      </div>
      {versionItem && (
        <RevisionDialog
          id={versionItem}
          revisionActions={(version, name) => (
            <DraftDiscussion
              project={projectId}
              asset={versionItem}
              version={version}
              name={name}
            />
          )}
          project={projectId}
          changed={() => setRevision((n) => n + 1)}
          close={() => setVersionItem(undefined)}
        />
      )}
      {parent && (
        <div className={styles.linkedRow}>
          <Button
            size="small"
            disabled={busy}
            icon={<ArrowLeft size={15} />}
            onClick={() => navigate(path.slice(0, -1))}
          >
            {t("mediaReference.back")}
          </Button>
          <Button
            size="small"
            type="link"
            disabled={busy}
            onClick={() => navigate([])}
          >
            {t(picking ? "mediaReference.mine" : "projectLibrary.title")}
          </Button>
          {path.map((folder, i) => (
            <div key={folder.id}>
              {" "}
              /{" "}
              {i === path.length - 1 ? (
                folder.name
              ) : (
                <Button
                  size="small"
                  type="link"
                  disabled={busy}
                  onClick={() => navigate(path.slice(0, i + 1))}
                >
                  {folder.name}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      {error && (
        <Alert
          type="error"
          message={apiErrorMessage(
            error.cause,
            t(listing ? "library.actionFailed" : "library.loadFailed"),
            t,
          )}
          action={
            <Button disabled={busy} onClick={() => setRevision((n) => n + 1)}>
              {t("library.retry")}
            </Button>
          }
        />
      )}
      {!listing && !error && <Spin />}
      {listing && !visible.length && (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={t(
            query || source !== "all"
              ? "sharedAssets.noMatch"
              : parent || picking
              ? "mediaReference.empty"
              : "sharedAssets.empty",
          )}
        >
          {(query || source !== "all") && (
            <Button
              onClick={() => {
                setQuery("");
                setSource("all");
                setPage(1);
              }}
            >
              {t("sharedAssets.reset")}
            </Button>
          )}
        </Empty>
      )}
      {listing &&
        visible.map((item) => (
          <div className={styles.sharedRow} key={item.id}>
            <div className={styles.fileInfo}>
              {item.kind === "folder" ? (
                <Folder size={21} />
              ) : (
                <FileText size={21} />
              )}
              <div>
                {item.kind === "folder" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => navigate([...path, item])}
                  >
                    {item.name}
                  </button>
                ) : item.project_owned && !picking ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setVersionItem(item.id)}
                  >
                    {item.name}
                  </button>
                ) : (
                  <strong>{item.name}</strong>
                )}
                <div className={styles.details}>
                  {!picking && (
                    <span>
                      {item.project_owned ? (
                        <Files size={13} />
                      ) : (
                        <Link2 size={13} />
                      )}
                      {t(
                        item.project_owned
                          ? "sharedAssets.owned"
                          : "sharedAssets.linked",
                      )}
                    </span>
                  )}
                  {item.kind === "file" && item.size_bytes != null && (
                    <span>
                      {item.size_bytes >= 1048576
                        ? (item.size_bytes / 1048576).toFixed(1) + " MB"
                        : Math.ceil(item.size_bytes / 1024) + " KB"}
                    </span>
                  )}
                  {item.updated_at && (
                    <span>{formatServerDateTime(item.updated_at, zone)}</span>
                  )}
                </div>
              </div>
            </div>
            <div className={styles.rowActions}>
              {!picking && item.kind === "file" && (
                <>
                  {item.project_owned && (
                    <>
                      <Button
                        size="small"
                        onClick={() => setVersionItem(item.id)}
                      >
                        {t("revision.history")}
                      </Button>
                      <DraftDiscussion
                        project={projectId}
                        asset={item.id}
                        name={item.name}
                      />
                    </>
                  )}
                  {onReference && (
                    <Button
                      size="small"
                      type="text"
                      disabled={busy}
                      onClick={() => onReference(item)}
                    >
                      {t("library.addToChat")}
                    </Button>
                  )}
                  <Button
                    size="small"
                    disabled={busy}
                    onClick={() => void act("download", item)}
                  >
                    {t("library.download")}
                  </Button>
                </>
              )}
              {!picking &&
                !readOnly &&
                listing?.canManage &&
                item.project_owned && (
                  <AssetActions
                    project={projectId}
                    parent={parent?.id}
                    node={item}
                    changed={() => setRevision((n) => n + 1)}
                  />
                )}
              {picking &&
                !readOnly &&
                item.can_manage &&
                item.kind === "file" && (
                  <Popconfirm
                    title={t("projectLibrary.submitHint", { name: item.name })}
                    onConfirm={() => act("submit", item)}
                    disabled={busy}
                  >
                    <Button size="small" disabled={busy}>
                      {t("projectLibrary.submit")}
                    </Button>
                  </Popconfirm>
                )}
              {!item.project_owned &&
                !readOnly &&
                (picking ? item.can_manage : listing.canManage && !parent) && (
                  <Popconfirm
                    title={t(
                      picking
                        ? "projectLibrary.confirmBind"
                        : "projectLibrary.confirmUnbind",
                      { name: item.name },
                    )}
                    onConfirm={() => act(picking ? "bind" : "unbind", item)}
                    disabled={busy}
                  >
                    <Button size="small" disabled={busy}>
                      {t(
                        picking
                          ? "projectLibrary.bind"
                          : "projectLibrary.unbind",
                      )}
                    </Button>
                  </Popconfirm>
                )}
            </div>
            {!picking &&
              item.project_owned &&
              previews
                .filter((c) => c.asset_id === item.id)
                .slice(0, 1)
                .map((c) => (
                  <div className={styles.rowPreview} key={c.comment_id}>
                    <PreviewLine row={c} />
                  </div>
                ))}
          </div>
        ))}
      {picking && listing && listing.total > pageSize && (
        <Pagination
          size="small"
          disabled={busy}
          current={page}
          total={listing.total}
          pageSize={pageSize}
          showSizeChanger={false}
          onChange={setPage}
        />
      )}
    </section>
  );
}
