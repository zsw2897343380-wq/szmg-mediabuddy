import { ReferenceAction } from "@/components/ui/ReferenceAction";
import { referenceFields } from "@/services/mediaReference";
import type { AudioInput } from "../model/types";

export function DubbingReference({
  input,
  taskId,
  busy,
}: {
  input: Partial<AudioInput>;
  taskId?: string;
  busy: boolean;
}) {
  if (!input.script?.trim()) return null;
  return (
    <ReferenceAction
      disabled={busy}
      snapshot={{
        kind: "dubbing",
        sourceId: taskId,
        title: input.name?.trim() || "AI 配音稿件",
        fields: referenceFields({
          配音文稿: input.script,
          音色: input.timbreName,
          语速: input.speed,
          任务编号: taskId,
        }),
      }}
    >
      引用文稿二次创作
    </ReferenceAction>
  );
}
