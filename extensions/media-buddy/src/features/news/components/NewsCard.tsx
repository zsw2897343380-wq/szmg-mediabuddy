import { ShieldAlert, NotebookPen } from "lucide-react";
import type { KeyboardEvent } from "react";
import { Badge } from "@/components/ui";
import {
  getCredibilityMeta,
  getNewsStatus,
  getNewsTags,
} from "../model/news.utils";
import type { NewsItem } from "../model/types";

export function NewsCard({
  item,
  active,
  onOpen,
}: {
  item: NewsItem;
  active: boolean;
  onOpen: (item: NewsItem) => void;
}) {
  const status = getNewsStatus(item.status);
  const credibility = getCredibilityMeta(item.credibilityLevel);
  const tags = getNewsTags(item);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onOpen(item);
    }
  };

  return (
    <article
      className={`news-card${active ? " news-card-active" : ""}`}
      role="button"
      tabIndex={0}
      onClick={() => onOpen(item)}
      onKeyDown={handleKeyDown}
    >
      {item.coverImageUrl ? (
        <div className="news-cover">
          <img
            src={item.coverImageUrl}
            alt=""
            loading="lazy"
            decoding="async"
            onError={(event) => {
              event.currentTarget.hidden = true;
            }}
          />
        </div>
      ) : null}
      <div className="news-body">
        <div className="news-topline">
          <span className="source-pill">
            {item.canonicalSourceName || item.sourceName || "未知信源"}
          </span>
          <span>{item.publishTime?.slice(0, 16) || "时间未知"}</span>
          <span>{item.category || "未分类"}</span>
          <span className="news-score">
            AI {item.totalScore?.toFixed(1) ?? "—"}
          </span>
          {item.isRecommended ? <span className="news-flag">推荐</span> : null}
        </div>
        <h3>{item.title || "未命名资讯"}</h3>
        <p className="news-excerpt">{item.contentText || "暂无正文摘要"}</p>
        <div className="news-tags">
          <Badge tone={status.tone}>{status.label}</Badge>
          <Badge tone={credibility.tone}>{credibility.label}</Badge>
          {item.doubtCount ? (
            <span className="news-doubt">
              <ShieldAlert size={13} /> 存疑 {item.doubtCount}
            </span>
          ) : null}
          {tags.slice(0, 3).map((tag) => (
            <span key={tag} className="tag-muted">
              #{tag}
            </span>
          ))}
        </div>
        {item.aiRecommendAngleSummary ? (
          <div className="angle-line">
            <NotebookPen size={13} />
            <span>{item.aiRecommendAngleSummary}</span>
          </div>
        ) : null}
      </div>
    </article>
  );
}
