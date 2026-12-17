import { useState } from "react";
import { ChevronDown, ChevronRight, Folder, FolderOpen } from "lucide-react";
import type { FileDirectoryNode } from "../model/types";

export function MediaDirectoryTree({
  separateExpand = false,
  nodes,
  selectedId,
  onSelect,
}: {
  separateExpand?: boolean;
  nodes: FileDirectoryNode[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelect = (node: FileDirectoryNode) => {
    const id = String(node.id);
    onSelect(id);
    if (!separateExpand && node.children?.length) toggleExpanded(id);
  };

  const renderNodes = (list: FileDirectoryNode[], depth: number) =>
    list.map((node) => {
      const id = String(node.id);
      const hasChildren = Boolean(node.children?.length);
      const expanded = expandedIds.has(id);
      return (
        <li key={id}>
          <div style={{ display: "flex" }}>
            {separateExpand && hasChildren && (
              <button
                type="button"
                className="icon-btn"
                aria-expanded={expanded}
                aria-label={(expanded ? "收起" : "展开") + node.name}
                onClick={() => toggleExpanded(id)}
              >
                {expanded ? (
                  <ChevronDown size={18} />
                ) : (
                  <ChevronRight size={18} />
                )}
              </button>
            )}
            <button
              type="button"
              className={`media-tree-item${selectedId === id ? " active" : ""}`}
              style={{ paddingLeft: `${8 + depth * 13}px` }}
              onClick={() => handleSelect(node)}
            >
              {hasChildren && !separateExpand ? (
                expanded ? (
                  <ChevronDown size={13} />
                ) : (
                  <ChevronRight size={13} />
                )
              ) : (
                <span className="media-tree-spacer" />
              )}
              <Folder size={14} />
              <span className="media-tree-name">
                {node.name || "未命名目录"}
              </span>
            </button>
          </div>
          {hasChildren && expanded ? (
            <ul className="media-tree-branch">
              {renderNodes(node.children ?? [], depth + 1)}
            </ul>
          ) : null}
        </li>
      );
    });

  return (
    <ul className="media-tree-branch media-tree-root">
      <li>
        <button
          type="button"
          className={`media-tree-item${selectedId === "0" ? " active" : ""}`}
          onClick={() => onSelect("0")}
        >
          <FolderOpen size={14} />
          <span className="media-tree-name">全部素材</span>
        </button>
      </li>
      {renderNodes(nodes, 1)}
    </ul>
  );
}
