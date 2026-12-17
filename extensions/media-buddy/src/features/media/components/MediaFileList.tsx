import {
  Captions,
  CheckCircle2,
  File,
  FileAudio,
  FileText,
  FileVideo2,
  Plus,
} from "lucide-react";
import { formatSize } from "@/shared/utils/format";
import { getMediaSourceLabel, getMediaTypeLabel } from "../model/media.utils";
import type { MediaFileItem } from "../model/types";

function FileTypeIcon({ type }: { type: string | undefined }) {
  if (type === "video") return <FileVideo2 size={20} />;
  if (type === "audio") return <FileAudio size={20} />;
  if (type === "text") return <FileText size={20} />;
  if (type === "srt") return <Captions size={20} />;
  return <File size={20} />;
}

export function MediaFileList({
  files,
  selectedIds,
  onToggle,
}: {
  files: MediaFileItem[];
  selectedIds: Set<string>;
  onToggle: (item: MediaFileItem) => void;
}) {
  if (!files.length) return null;

  return (
    <div className="media-file-list">
      {files.map((item) => {
        const id = String(item.id);
        const selected = selectedIds.has(id);
        return (
          <button
            key={id}
            type="button"
            className={`media-file${selected ? " is-selected" : ""}`}
            aria-pressed={selected}
            onClick={() => onToggle(item)}
          >
            <span className="media-file-thumb">
              <FileTypeIcon type={item.type} />
              {item.thumbnailIdUrl ? (
                <img
                  src={item.thumbnailIdUrl}
                  alt=""
                  loading="lazy"
                  onError={(event) => {
                    event.currentTarget.style.display = "none";
                  }}
                />
              ) : null}
            </span>
            <span className="media-file-main">
              <span className="media-file-name">
                {item.name || "未命名素材"}
              </span>
              <span className="media-file-meta">
                {getMediaSourceLabel(item.sourceType)} ·{" "}
                {getMediaTypeLabel(item.type)} · {formatSize(item.fileSize)} ·{" "}
                {item.updateTime?.slice(0, 16) || "时间未知"}
              </span>
              {item.tags?.length ? (
                <span className="media-file-tags">
                  {item.tags.slice(0, 3).map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </span>
              ) : null}
            </span>
            <span className="media-file-check">
              {selected ? <CheckCircle2 size={17} /> : <Plus size={17} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
