import { MessageSquarePlus, Play } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import {
  Badge,
  Field,
  SectionTitle,
  SelectMenu,
  type SelectOption,
} from "@/components/ui";
import { INITIAL_COMMENT_FORM } from "../model/constants";
import { formatTimepoint, getCommentTypeLabel } from "../model/review.utils";
import type { ReviewComment, ReviewCommentForm } from "../model/types";

const COMMENT_TYPE_OPTIONS: SelectOption[] = [
  { value: "1", label: "建议" },
  { value: "2", label: "提示" },
  { value: "3", label: "修改" },
];

interface ReviewCommentSectionProps {
  fileId: string;
  comments: ReviewComment[];
  busy: boolean;
  onAddComment: (form: ReviewCommentForm) => Promise<boolean>;
  onSeek: (seconds: number | undefined) => void;
}

export function ReviewCommentSection({
  fileId,
  comments,
  busy,
  onAddComment,
  onSeek,
}: ReviewCommentSectionProps) {
  const [commentForm, setCommentForm] = useState<ReviewCommentForm>({
    ...INITIAL_COMMENT_FORM,
  });

  useEffect(() => {
    setCommentForm({ ...INITIAL_COMMENT_FORM });
  }, [fileId]);

  const submitComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const ok = await onAddComment(commentForm);
    if (ok) setCommentForm({ ...INITIAL_COMMENT_FORM });
  };

  return (
    <div>
      <SectionTitle
        title={`时间点评论（${comments.length}）`}
        subtitle="点击评论时间点可跳转到视频对应位置"
      />
      <form className="comment-form" onSubmit={submitComment}>
        <div className="form-grid three">
          <Field label="时间点（秒）">
            <input
              type="number"
              min="0"
              step="0.1"
              inputMode="decimal"
              value={commentForm.timePoint}
              onChange={(event) =>
                setCommentForm((prev) => ({
                  ...prev,
                  timePoint: event.target.value,
                }))
              }
              placeholder="例如 12.5"
            />
          </Field>
          <Field label="评论类型">
            <SelectMenu
              value={commentForm.commentType}
              options={COMMENT_TYPE_OPTIONS}
              onChange={(value) =>
                setCommentForm((prev) => ({ ...prev, commentType: value }))
              }
              ariaLabel="评论类型"
            />
          </Field>
          <Field label="评论内容">
            <input
              value={commentForm.content}
              onChange={(event) =>
                setCommentForm((prev) => ({
                  ...prev,
                  content: event.target.value,
                }))
              }
              placeholder="输入修改建议"
            />
          </Field>
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          <MessageSquarePlus size={15} /> 添加时间点评论
        </button>
      </form>

      <div className="comment-list">
        {comments.length === 0 ? (
          <p className="muted-note">暂无评论，添加第一条时间点意见吧。</p>
        ) : (
          comments.map((comment, index) => (
            <button
              key={comment.id || index}
              type="button"
              className="comment-row"
              onClick={() => onSeek(comment.timePoint)}
            >
              <span className="comment-time">
                <Play size={12} /> {formatTimepoint(comment.timePoint)}
              </span>
              <span className="comment-body">
                <span className="comment-meta">
                  <Badge tone="blue">
                    {getCommentTypeLabel(comment.commentType)}
                  </Badge>
                  <strong>
                    {comment.createByName || comment.createBy || "审核人"}
                  </strong>
                  <span>{comment.createTime || ""}</span>
                </span>
                <span className="comment-text">
                  {comment.content || "（无内容）"}
                </span>
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
