import { ShieldCheck, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Field, SectionTitle } from "@/components/ui";
import type { ReviewDecisionAction, ReviewNode } from "../model/types";

interface ReviewDecisionPanelProps {
  fileId: string;
  currentNode: ReviewNode | null;
  busy: boolean;
  onDecide: (
    action: ReviewDecisionAction,
    message: string,
    nodeCode: string | undefined,
  ) => Promise<boolean>;
}

export function ReviewDecisionPanel({
  fileId,
  currentNode,
  busy,
  onDecide,
}: ReviewDecisionPanelProps) {
  const [decisionMessage, setDecisionMessage] = useState("");
  const [backNodeCode, setBackNodeCode] = useState(currentNode?.nodeCode ?? "");
  const nodeSignature = `${fileId}:${currentNode?.taskId ?? ""}:${currentNode?.nodeCode ?? ""}`;

  useEffect(() => {
    setDecisionMessage("");
    setBackNodeCode(currentNode?.nodeCode ?? "");
  }, [nodeSignature, currentNode?.nodeCode]);

  const handleDecision = async (action: ReviewDecisionAction) => {
    const nodeCode =
      action === "back"
        ? backNodeCode || currentNode?.nodeCode
        : currentNode?.nodeCode;
    const ok = await onDecide(action, decisionMessage.trim(), nodeCode);
    if (ok) setDecisionMessage("");
  };

  return (
    <div className="review-decision">
      <SectionTitle
        title="审核决策"
        subtitle={
          currentNode
            ? `当前节点：${currentNode.nodeName || "未命名"}（${currentNode.nodeCode || "—"}）`
            : "当前没有可处理的审核节点"
        }
      />
      <Field label="审批备注">
        <textarea
          rows={2}
          value={decisionMessage}
          onChange={(event) => setDecisionMessage(event.target.value)}
          placeholder="填写通过或驳回说明"
        />
      </Field>
      <div className="form-grid two">
        <Field
          label="驳回节点 code"
          hint="驳回时回退到指定节点，留空使用当前节点"
        >
          <input
            value={backNodeCode}
            onChange={(event) => setBackNodeCode(event.target.value)}
            placeholder={currentNode?.nodeCode || "nodeCode"}
          />
        </Field>
        <div className="decision-buttons">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !currentNode}
            onClick={() => void handleDecision("pass")}
          >
            <ShieldCheck size={15} /> 通过到下一级
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy || !currentNode}
            onClick={() => void handleDecision("back")}
          >
            <Undo2 size={15} /> 驳回
          </button>
        </div>
      </div>
    </div>
  );
}
