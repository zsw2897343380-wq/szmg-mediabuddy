import AssetActions from "./AssetActions";
import LibrarySearch from "../../components/LibrarySearch";
import RevisionDialog from "../../components/RevisionDialog";
import { useEffect, useState } from "react";
import { Alert, Button, Pagination, Popconfirm, Spin } from "antd";
import { ArrowLeft, File, Folder, Plus } from "lucide-react";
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
    void load().catch((err: unknown) => {
      if (!signal.aborted) setError({ cause: err });
    });
    return () => controller.abort();
  }, [projectId, picking, parent, page, revision]);

  function navigate(next: ProjectLibraryItem[], pick = picking) {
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
        if (picking) navigate([], false);
        else setRevision((n) => n + 1);
      }
    } catch (err) {
      setError({ cause: err });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.linkedLibrary}>
      <div className={styles.assetHeading}>
        <div>
          <h2>{t(picking ? "mediaReference.mine" : "projectLibrary.title")}</h2>
          <p>{t(picking ? "projectLibrary.warning" : "projectLibrary.hint")}</p>
        </div>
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
      {versionItem && (
        <RevisionDialog
          id={versionItem}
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
          <span>{path.map((folder) => folder.name).join(" / ")}</span>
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
      {listing?.total === 0 && (
        <p>
          {t(
            parent || picking ? "mediaReference.empty" : "projectLibrary.empty",
          )}
        </p>
      )}
      {listing?.items.map((item) => (
        <div className={styles.linkedRow} key={item.id}>
          {item.kind === "folder" ? (
            <button
              className={styles.linkedFolder}
              type="button"
              disabled={busy}
              onClick={() => navigate([...path, item])}
            >
              <Folder size={16} />
              {item.name}
            </button>
          ) : (
            <span>
              <File size={16} />
              {item.project_owned && t("projectLibrary.owned")}
              {item.name}
            </span>
          )}
          {!picking && item.kind === "file" && (
            <>
              {item.project_owned && (
                <Button size="small" onClick={() => setVersionItem(item.id)}>
                  {t("revision.history")}
                </Button>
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
          {picking && !readOnly && item.can_manage && item.kind === "file" && (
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
                  {t(picking ? "projectLibrary.bind" : "projectLibrary.unbind")}
                </Button>
              </Popconfirm>
            )}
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
