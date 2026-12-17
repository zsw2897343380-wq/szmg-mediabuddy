import { ReferenceCard } from "../../components/MediaReference";
import { readReference } from "../../utils/mediaReference";
import { useTranslation } from "react-i18next";
import Markdown from "../../components/Markdown/LazyMarkdown";
import {
  extractAskQuestions,
  isAskHitl,
  type HitlDecisionHandler,
} from "../../api/types/hitl";
import AskQuestionCard from "../Chat/components/AskQuestionCard";
import HitlApprovalCard from "../Chat/components/HitlApprovalCard";
import { ToolDetailsInline } from "../Chat/components/MessageBubble";
import type { ChatMessage } from "../Chat/hooks/useChat";
import { formatChatStreamError } from "../../utils/chatStreamError";
import styles from "./index.module.less";

export default function EmbeddedMessages({
  messages,
  onDecision,
  agentId,
}: {
  messages: ChatMessage[];
  onDecision: HitlDecisionHandler;
  agentId?: string | null;
}) {
  const { t } = useTranslation();
  return (
    <>
      {messages.map((message) => {
        const hitl = message.hitlData;
        if (hitl)
          return (
            <div key={message.id} className={styles.bubble}>
              {isAskHitl(hitl.action_requests) ? (
                <AskQuestionCard
                  questions={extractAskQuestions(hitl.action_requests)}
                  status={hitl.status || "pending"}
                  onSubmit={(answer) =>
                    onDecision(
                      hitl.action_requests.map(() => ({
                        type: "respond",
                        message: answer,
                      })),
                      undefined,
                      hitl.pending_id,
                    )
                  }
                  onDismiss={() =>
                    onDecision(
                      hitl.action_requests.map(() => ({ type: "reject" })),
                      undefined,
                      hitl.pending_id,
                    )
                  }
                />
              ) : (
                <HitlApprovalCard
                  actions={hitl.action_requests}
                  status={hitl.status || "pending"}
                  resolution={hitl.resolution}
                  pendingId={hitl.pending_id}
                  onDecision={onDecision}
                />
              )}
            </div>
          );
        if (message.toolData)
          return (
            <div key={message.id} className={styles.tool}>
              <ToolDetailsInline
                toolData={message.toolData}
                isStreaming={message.status === "streaming"}
                agentId={agentId}
                forceInline
              />
            </div>
          );
        if (!message.content && !message.attachments?.length) return null;
        const reference =
          message.role === "user" ? readReference(message.content || "") : null;
        return (
          <article
            key={message.id}
            className={`${styles.bubble} ${
              message.role === "user" ? styles.user : ""
            }`}
          >
            {reference?.snapshots.map((snapshot, index) => (
              <ReferenceCard key={index} snapshot={snapshot} />
            ))}
            {message.status === "error" ? (
              <p role="alert">{formatChatStreamError(message.content, t)}</p>
            ) : (
              <Markdown
                content={reference?.prompt ?? message.content}
                isStreaming={message.status === "streaming"}
              />
            )}
            {message.attachments?.map((file, i) => (
              <p key={i} className={styles.fileName}>
                {file.filename}
              </p>
            ))}
          </article>
        );
      })}
    </>
  );
}
