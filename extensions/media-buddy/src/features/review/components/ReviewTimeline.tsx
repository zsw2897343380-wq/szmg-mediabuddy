import { Badge, SectionTitle } from "@/components/ui";
import { getFlowLabel, getFlowTone } from "../model/review.utils";
import type { ReviewNode } from "../model/types";

export function ReviewTimeline({ history }: { history: ReviewNode[] }) {
  if (!history.length) return null;

  return (
    <div>
      <SectionTitle title="流程记录" />
      <div className="timeline">
        {history.map((task, index) => (
          <div key={task.id || index} className="timeline-item">
            <span
              className={`timeline-dot timeline-${getFlowTone(task.flowStatus)}`}
            />
            <div>
              <div className="timeline-head">
                <strong>{task.nodeName || "未命名节点"}</strong>
                <Badge tone={getFlowTone(task.flowStatus)}>
                  {getFlowLabel(task)}
                </Badge>
              </div>
              <div className="timeline-meta">
                {task.approveName ? (
                  <span>处理人：{task.approveName}</span>
                ) : null}
                {task.createTime ? <span>提交：{task.createTime}</span> : null}
                {task.updateTime ? <span>处理：{task.updateTime}</span> : null}
              </div>
              {task.message ? (
                <p className="timeline-msg">{task.message}</p>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
