import { ReferenceAction } from "@/components/ui/ReferenceAction";
import { newsReference } from "../model/reference";
import { useEffect, useState, type FormEvent } from "react";
import { EyeOff, Send, Sparkles } from "lucide-react";
import {
  Badge,
  Drawer,
  EmptyBlock,
  ErrorBanner,
  Field,
  LoadingBlock,
  NoticeBanner,
  SectionTitle,
} from "@/components/ui";
import { NEWS_SCORE_LABELS } from "../model/constants";
import {
  getCredibilityMeta,
  getNewsStatus,
  getNewsTags,
} from "../model/news.utils";
import type { NewsConvertPayload, NewsItem } from "../model/types";

interface NewsDetailDrawerProps {
  open: boolean;
  selected: NewsItem | null;
  loading: boolean;
  referenceDetail: NewsItem | null;
  notice: string;
  error: string;
  actionBusy: boolean;
  onClose: () => void;
  onRetry?: () => void;
  onIgnore: () => Promise<void>;
  onConvert: (payload: NewsConvertPayload | null) => Promise<boolean>;
}

function readConvertPayload(form: HTMLFormElement): NewsConvertPayload | null {
  const data = new FormData(form);
  const getText = (key: string) => {
    const value = data.get(key);
    return typeof value === "string" ? value.trim() : "";
  };

  const payload: NewsConvertPayload = {};
  const title = getText("title");
  const broadcastSlot = getText("broadcastSlot");
  const reportAngle = getText("reportAngle");
  const interviewSuggestion = getText("interviewSuggestion");
  const durationText = getText("targetDuration");

  if (title) payload.title = title;
  if (broadcastSlot) payload.broadcastSlot = broadcastSlot;
  if (reportAngle) payload.reportAngle = reportAngle;
  if (interviewSuggestion) payload.interviewSuggestion = interviewSuggestion;
  if (durationText) {
    const duration = Number(durationText);
    if (Number.isFinite(duration) && duration >= 0)
      payload.targetDuration = duration;
  }

  return Object.keys(payload).length ? payload : null;
}

export function NewsDetailDrawer({
  open,
  selected,
  referenceDetail,
  loading,
  notice,
  error,
  actionBusy,
  onClose,
  onRetry,
  onIgnore,
  onConvert,
}: NewsDetailDrawerProps) {
  const [convertOpen, setConvertOpen] = useState(false);

  useEffect(() => {
    setConvertOpen(false);
  }, [open, selected?.id]);

  const handleConvert = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const ok = await onConvert(readConvertPayload(event.currentTarget));
    if (ok) setConvertOpen(false);
  };

  const status = getNewsStatus(selected?.status);
  const credibility = getCredibilityMeta(selected?.credibilityLevel);
  const tags = selected ? getNewsTags(selected) : [];
  const title = selected?.title?.trim();
  const sourceUrl = selected?.sourceUrl?.trim();
  const original =
    sourceUrl && /^https?:\/\//i.test(sourceUrl) ? sourceUrl : undefined;
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="资讯详情"
      backLabel="返回资讯列表"
      className="news-detail-drawer"
      footer={
        selected ? (
          <div className="news-detail-actions">
            {original ? (
              <a
                className="news-original-link"
                href={original}
                target="_blank"
                rel="noopener noreferrer"
              >
                查看原文
              </a>
            ) : (
              <button
                className="news-original-link"
                type="button"
                disabled
                title="该资讯暂无原文链接"
              >
                查看原文
              </button>
            )}
            {title ? (
              <ReferenceAction
                key={selected.id}
                disabled={loading || !referenceDetail}
                snapshot={newsReference(referenceDetail ?? selected)}
              >
                转入 MediaBuddy
              </ReferenceAction>
            ) : null}
          </div>
        ) : null
      }
    >
      {loading && !selected ? (
        <LoadingBlock />
      ) : (
        <div className="detail-stack">
          {error ? <ErrorBanner message={error} onRetry={onRetry} /> : null}
          {notice ? <NoticeBanner>{notice}</NoticeBanner> : null}

          {selected ? (
            <>
              <div className="news-detail-rating">
                <Badge tone={credibility.tone}>{credibility.label}</Badge>
                <strong aria-label="AI 综合分">
                  {selected.totalScore?.toFixed(1) ?? "—"}
                </strong>
              </div>
              <h2 className="news-detail-title">{title || "未命名资讯"}</h2>
              <div className="detail-meta">
                <span>
                  {selected.canonicalSourceName || selected.sourceName}
                </span>
                <span>{selected.category}</span>
                <span>{selected.publishTime}</span>
              </div>
              <p className="article-text news-detail-article">
                {selected.contentText || "暂无正文。"}
              </p>

              <details
                className="news-detail-tools"
                open={convertOpen || undefined}
              >
                <summary>评分详情与资讯处理</summary>
                <div className="detail-stack">
                  <div>
                    <Badge tone={status.tone}>{status.label}</Badge>
                  </div>
                  {selected.aiRecommendAngleSummary ? (
                    <div className="callout">
                      <Sparkles size={15} />
                      <div>
                        <strong>推荐报道角度</strong>
                        <p>{selected.aiRecommendAngleSummary}</p>
                      </div>
                    </div>
                  ) : null}

                  <div className="detail-grid">
                    <div>
                      <h4 className="detail-label">AI 五维评分</h4>
                      <div className="score-bars">
                        {Object.entries(selected.scoresDto ?? {}).map(
                          ([key, value]) => (
                            <div key={key} className="score-row">
                              <span>{NEWS_SCORE_LABELS[key] ?? key}</span>
                              <div className="score-track">
                                <div
                                  className="score-fill"
                                  style={{
                                    width: `${Math.min(100, Math.max(0, value * 10))}%`,
                                  }}
                                />
                              </div>
                              <b>{value}</b>
                            </div>
                          ),
                        )}
                      </div>
                    </div>
                    <div>
                      <h4 className="detail-label">AI 标签</h4>
                      <div className="tag-cloud">
                        {tags.map((tag) => (
                          <span key={tag} className="tag-muted">
                            #{tag}
                          </span>
                        ))}
                      </div>
                      <h4 className="detail-label">存疑点</h4>
                      {selected.doubtsList?.length ? (
                        <ul className="doubt-list">
                          {selected.doubtsList.map((doubt, index) => (
                            <li key={index}>
                              <strong>{doubt.text}</strong>
                              <span>{doubt.reason}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="muted-note">暂无存疑点</p>
                      )}
                    </div>
                  </div>

                  {selected.topicId ? (
                    <div className="info-banner">
                      <span>关联选题 ID：{selected.topicId}</span>
                    </div>
                  ) : null}

                  {convertOpen ? (
                    <form className="convert-form" onSubmit={handleConvert}>
                      <SectionTitle
                        title="转选题"
                        subtitle="留空的字段将使用资讯默认值"
                      />
                      <div className="form-grid two">
                        <Field label="选题标题">
                          <input name="title" placeholder={selected.title} />
                        </Field>
                        <Field label="目标时长（秒）">
                          <input
                            name="targetDuration"
                            type="number"
                            min="0"
                            placeholder="例如 180"
                          />
                        </Field>
                        <Field label="播出档期">
                          <input
                            name="broadcastSlot"
                            placeholder="例如 晚间新闻"
                          />
                        </Field>
                        <Field label="报道角度">
                          <input
                            name="reportAngle"
                            placeholder={
                              selected.aiRecommendAngleSummary || "输入报道角度"
                            }
                          />
                        </Field>
                      </div>
                      <Field label="采访建议">
                        <textarea
                          name="interviewSuggestion"
                          rows={2}
                          placeholder="可选"
                        />
                      </Field>
                      <div className="inline-actions">
                        <button
                          type="submit"
                          className="btn btn-primary"
                          disabled={actionBusy}
                        >
                          <Send size={15} /> 确认转选题
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => setConvertOpen(false)}
                        >
                          取消
                        </button>
                      </div>
                    </form>
                  ) : null}

                  <div className="drawer-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={actionBusy || selected.status === 1}
                      onClick={() => setConvertOpen(true)}
                    >
                      <Send size={15} />{" "}
                      {selected.status === 1 ? "已转选题" : "转为选题"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={actionBusy || selected.status === 2}
                      onClick={() => void onIgnore()}
                    >
                      <EyeOff size={15} />{" "}
                      {selected.status === 2 ? "已忽略" : "忽略资讯"}
                    </button>
                  </div>
                </div>
              </details>
            </>
          ) : !error && !notice ? (
            <EmptyBlock
              title="未找到该资讯"
              hint="该资讯可能已下线，或链接地址有误"
            />
          ) : null}
        </div>
      )}
    </Drawer>
  );
}
