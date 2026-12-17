import { useEffect, useRef, useMemo, useState, type FormEvent } from "react";
import { Folder, Loader2, RotateCcw, Search, Tag } from "lucide-react";
import {
  Drawer,
  EmptyBlock,
  ErrorBanner,
  LoadingBlock,
  Pagination,
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/useAsyncAction";
import { getErrorMessage } from "@/services/http";
import { mediaApi } from "../api/media.api";
import {
  useMediaBrowse,
  useMediaDirectoryTree,
  useMediaLibrary,
  useMediaSearch,
} from "../hooks/useMediaQueries";
import {
  findDirectoryName,
  getMediaSourceLabel,
  getMediaTypeLabel,
  matchesMediaSelection,
  MEDIA_SCOPE_LABELS,
  parseMediaTags,
} from "../model/media.utils";
import type { MediaFileItem, MediaPickerConfig } from "../model/types";
import { MediaDirectoryTree } from "./MediaDirectoryTree";
import { MediaFileList } from "./MediaFileList";

const PAGE_SIZE = 24;

interface MediaPickerDrawerProps extends MediaPickerConfig {
  open: boolean;
  initialSelected?: MediaFileItem[];
  onClose: () => void;
  onConfirm: (items: MediaFileItem[]) => void;
}

export function MediaPickerDrawer({
  open,
  title,
  scope,
  mediaType,
  sourceTypes,
  multiple = false,
  initialSelected = [],
  onClose,
  onConfirm,
}: MediaPickerDrawerProps) {
  const [compact, setCompact] = useState(
    () => window.matchMedia("(max-width: 960px)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(max-width: 960px)");
    const update = () => setCompact(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<"files" | "tree" | "tags" | "selected">(
    "files",
  );
  const [directoryId, setDirectoryId] = useState("0");
  const [pageNum, setPageNum] = useState(1);
  const [keywordDraft, setKeywordDraft] = useState("");
  const [keyword, setKeyword] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [tagItems, setTagItems] = useState<MediaFileItem[] | null>(null);
  const [tagError, setTagError] = useState("");
  const [selected, setSelected] = useState<MediaFileItem[]>(initialSelected);
  const { busy: tagBusy, run: runTagMatch } = useAsyncAction();

  const libraryQuery = useMediaLibrary(scope);
  const treeQuery = useMediaDirectoryTree();
  const library = libraryQuery.data;
  const treeNodes =
    (scope === "PUBLIC" ? treeQuery.data?.public : treeQuery.data?.personal) ??
    [];
  const isTagMode = tagItems !== null && (!compact || view === "tags");
  const isSearchMode = keyword.trim().length > 0 && !isTagMode;

  const browseParams = useMemo(
    () => ({
      libraryId: library?.id ?? "",
      directoryId,
      scope,
      type: mediaType,
      pageNum,
      pageSize: PAGE_SIZE,
    }),
    [library?.id, directoryId, scope, mediaType, pageNum],
  );
  const searchParams = useMemo(
    () => ({
      keyword,
      scope,
      type: mediaType,
      libraryId: library?.id ?? "",
      pageNum,
      pageSize: PAGE_SIZE,
    }),
    [keyword, scope, mediaType, library?.id, pageNum],
  );

  const browseQuery = useMediaBrowse(
    browseParams,
    Boolean(library?.id) && !isTagMode && !isSearchMode,
  );
  const searchQuery = useMediaSearch(
    searchParams,
    Boolean(library?.id) && isSearchMode && !isTagMode,
  );

  useEffect(() => {
    scrollRef.current?.scrollTo(0, 0);
  }, [view, directoryId, pageNum, keyword, tagItems]);
  const filterItems = (items: MediaFileItem[]) =>
    items.filter((item) =>
      matchesMediaSelection(item, scope, mediaType, sourceTypes),
    );

  const activeItems = isTagMode
    ? filterItems(tagItems ?? [])
    : isSearchMode
      ? filterItems(searchQuery.data?.rows ?? [])
      : filterItems(browseQuery.data?.files?.rows ?? []);
  const activeTotal = isTagMode
    ? activeItems.length
    : isSearchMode
      ? (searchQuery.data?.total ?? 0)
      : (browseQuery.data?.files?.total ?? 0);
  const activeError = (compact ? view === "tags" : !!tagError || isTagMode)
    ? tagError
    : isSearchMode
      ? searchQuery.error
      : browseQuery.error;
  const activeLoading = isTagMode
    ? tagBusy
    : isSearchMode
      ? searchQuery.loading
      : browseQuery.loading;
  const folders =
    isSearchMode || isTagMode
      ? []
      : (browseQuery.data?.folders ?? []).filter(
          (item) => item.itemType === "folder",
        );
  const currentDirectoryName =
    directoryId === "0"
      ? "全部素材"
      : findDirectoryName(treeNodes, directoryId) || "当前目录";
  const selectedIds = useMemo(
    () => new Set(selected.map((item) => String(item.id))),
    [selected],
  );
  const selectedSourceLabel = sourceTypes?.map(getMediaSourceLabel).join(" / ");

  const handleSelectDirectory = (id: string) => {
    setView("files");
    setDirectoryId(id);
    setPageNum(1);
    setKeyword("");
    setKeywordDraft("");
    setTagItems(null);
    setTagError("");
  };

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTagItems(null);
    setTagError("");
    setKeyword(keywordDraft.trim());
    setPageNum(1);
  };

  const resetSearch = () => {
    setKeyword("");
    setKeywordDraft("");
    setPageNum(1);
  };

  const handleTagMatch = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    const tags = parseMediaTags(tagDraft);
    if (!tags.length) {
      setTagError("请输入至少一个标签，例如：人物、街景");
      return;
    }

    setTagError("");
    await runTagMatch(async () => {
      try {
        const result = await mediaApi.matchByTags(tags);
        setTagItems(filterItems(result.data ?? []));
        setKeyword("");
        setKeywordDraft("");
        setPageNum(1);
      } catch (error) {
        setTagError(getErrorMessage(error));
      }
    });
  };

  const clearTagMode = () => {
    setTagItems(null);
    setTagError("");
    setPageNum(1);
  };

  const toggleSelection = (item: MediaFileItem) => {
    setSelected((prev) => {
      const exists = prev.some(
        (current) => String(current.id) === String(item.id),
      );
      if (!multiple) return exists ? [] : [item];
      if (exists)
        return prev.filter((current) => String(current.id) !== String(item.id));
      return [...prev, item];
    });
  };

  const retryActive = () => {
    if (isTagMode) {
      void handleTagMatch();
      return;
    }
    if (isSearchMode) {
      void searchQuery.refresh();
      return;
    }
    void browseQuery.refresh();
    void treeQuery.refresh();
  };

  const handleConfirm = () => {
    if (!selected.length) return;
    onConfirm(selected);
  };

  const emptyTitle = sourceTypes?.includes("scene")
    ? "当前筛选下没有可用镜头"
    : sourceTypes?.includes("interview")
      ? "当前筛选下没有可用采访素材"
      : "当前没有可用素材";
  const emptyHint = isTagMode
    ? "换个标签组合再试一次"
    : "可切换目录、修改关键词或使用标签匹配";

  return (
    <Drawer open={open} onClose={onClose} title={title} wide>
      <div className="media-picker">
        {compact && (
          <div className="picker-nav" role="group" aria-label="素材浏览方式">
            {(
              [
                ["files", "素材"],
                ["tree", "目录"],
                ["tags", "标签"],
                ["selected", "已选 " + selected.length],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                disabled={tagBusy}
                aria-pressed={view === key}
                onClick={() => {
                  setView(key);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="picker-scroll" ref={scrollRef}>
          {!compact && (
            <div className="media-picker-heading">
              <div>
                <strong>{library?.name || MEDIA_SCOPE_LABELS[scope]}</strong>
                <span>
                  {MEDIA_SCOPE_LABELS[scope]} · {getMediaTypeLabel(mediaType)}
                  {selectedSourceLabel ? ` · ${selectedSourceLabel}` : ""}
                </span>
              </div>
              <span className="media-picker-total">
                共 {activeTotal.toLocaleString()} 个
              </span>
            </div>
          )}
          {libraryQuery.error ? (
            <ErrorBanner
              message={libraryQuery.error}
              onRetry={() => void libraryQuery.refresh()}
            />
          ) : libraryQuery.loading ? (
            <LoadingBlock label="正在读取素材库…" />
          ) : (
            <>
              {compact &&
                view === "selected" &&
                (selected.length ? (
                  <>
                    <span className="muted-note">点击素材可取消选择</span>
                    <MediaFileList
                      files={selected}
                      selectedIds={selectedIds}
                      onToggle={toggleSelection}
                    />
                  </>
                ) : (
                  <EmptyBlock
                    title="还没有选择素材"
                    hint="在素材列表中点选文件"
                  />
                ))}
              {(!compact || view === "files") && (
                <form className="media-search" onSubmit={handleSearch}>
                  <div className="search-input grow">
                    <Search size={15} />
                    <input
                      value={keywordDraft}
                      onChange={(event) => setKeywordDraft(event.target.value)}
                      placeholder="搜索素材名称或标签"
                      aria-label="搜索素材名称或标签"
                      enterKeyHint="search"
                    />
                  </div>
                  <button type="submit" className="btn btn-primary btn-small">
                    搜索
                  </button>
                  {isSearchMode ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      onClick={resetSearch}
                    >
                      返回浏览
                    </button>
                  ) : null}
                </form>
              )}
              {(!compact || view === "tags") && (
                <form className="media-tag-match" onSubmit={handleTagMatch}>
                  <Tag size={14} />
                  <input
                    value={tagDraft}
                    onChange={(event) => setTagDraft(event.target.value)}
                    placeholder="按标签匹配，例如：人物、街景"
                    aria-label="按标签匹配素材"
                    enterKeyHint="search"
                  />
                  <button
                    type="submit"
                    className="btn btn-ghost btn-small"
                    disabled={tagBusy}
                  >
                    {tagBusy ? <Loader2 size={13} className="spin" /> : null}
                    标签匹配
                  </button>
                  {isTagMode ? (
                    <button
                      type="button"
                      className="text-btn"
                      onClick={clearTagMode}
                    >
                      退出标签匹配
                    </button>
                  ) : null}
                </form>
              )}

              {compact && view === "tags" && !isTagMode && !tagError && (
                <p className="muted-note">
                  {tagBusy
                    ? "正在匹配素材…"
                    : "输入一个或多个标签，用逗号分隔。"}
                </p>
              )}
              {activeError &&
              (!compact || view === "files" || view === "tags") ? (
                <ErrorBanner
                  message={activeError}
                  onRetry={tagError ? undefined : retryActive}
                />
              ) : null}

              <div className="media-picker-body">
                {(!compact || view === "tree") && (
                  <aside className="media-tree-panel">
                    <div className="media-tree-head">
                      <Folder size={14} />
                      <span>目录</span>
                    </div>
                    {treeQuery.error ? (
                      <button
                        type="button"
                        className="text-btn media-tree-retry"
                        onClick={() => void treeQuery.refresh()}
                      >
                        <RotateCcw size={12} /> 目录加载失败，重试
                      </button>
                    ) : treeQuery.loading ? (
                      <span className="muted-note">目录加载中…</span>
                    ) : (
                      <MediaDirectoryTree
                        nodes={treeNodes}
                        selectedId={directoryId}
                        separateExpand={compact}
                        onSelect={handleSelectDirectory}
                      />
                    )}
                  </aside>
                )}
                {(!compact ||
                  view === "files" ||
                  (view === "tags" && isTagMode)) && (
                  <div className="media-picker-main">
                    <div className="media-path">
                      <span>
                        {compact ? MEDIA_SCOPE_LABELS[scope] + " · " : ""}
                        {isSearchMode || isTagMode
                          ? "全库"
                          : currentDirectoryName}
                      </span>
                      {isTagMode ? <em>标签匹配结果</em> : null}
                      {isSearchMode ? <em>搜索结果</em> : null}
                    </div>

                    {folders.length ? (
                      <div className="media-folder-row">
                        {folders.map((folder) => (
                          <button
                            key={folder.id}
                            type="button"
                            className="media-folder-chip"
                            onClick={() =>
                              handleSelectDirectory(String(folder.id))
                            }
                          >
                            <Folder size={13} />
                            {folder.name || "未命名目录"}
                          </button>
                        ))}
                      </div>
                    ) : null}

                    {activeLoading && !activeItems.length ? (
                      <LoadingBlock label="正在读取素材…" />
                    ) : activeItems.length ? (
                      <MediaFileList
                        files={activeItems}
                        selectedIds={selectedIds}
                        onToggle={toggleSelection}
                      />
                    ) : (
                      <EmptyBlock title={emptyTitle} hint={emptyHint} />
                    )}

                    {!isTagMode && activeTotal > PAGE_SIZE ? (
                      <Pagination
                        page={pageNum}
                        pageSize={PAGE_SIZE}
                        total={activeTotal}
                        onChange={setPageNum}
                      />
                    ) : null}
                  </div>
                )}
              </div>
            </>
          )}{" "}
        </div>
        {library && (
          <div className="media-picker-footer">
            <span className="media-picker-selected">
              已选 {selected.length} 个
              {selected.length
                ? ` · ${selected
                    .slice(0, 2)
                    .map((item) => item.name || item.id)
                    .join("、")}`
                : ""}
            </span>
            <div className="media-picker-actions">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!selected.length}
                onClick={handleConfirm}
              >
                确认选择
                {compact && selected.length ? " (" + selected.length + ")" : ""}
              </button>
            </div>
          </div>
        )}
      </div>
    </Drawer>
  );
}
