import { useEffect, useRef, useState } from "react";
import {
  ReferenceTransferError,
  stageReference,
  inReferencePicker,
  type ReferenceSnapshot,
} from "@/services/mediaReference";

export function ReferenceAction({
  snapshot,
  disabled,
  children,
}: {
  snapshot: ReferenceSnapshot;
  disabled: boolean;
  children: string;
}) {
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => active.current?.abort(), []);
  async function transfer() {
    if (active.current) return;
    const ctrl = new AbortController();
    active.current = ctrl;
    setBusy(true);
    setError("");
    try {
      const destination = await stageReference(snapshot, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (inReferencePicker()) {
        const id = new URLSearchParams(destination.split("#")[1]).get(
          "media-reference",
        );
        window.parent.postMessage(
          { type: "octop.reference", id },
          window.location.origin,
        );
      } else window.location.assign(destination);
    } catch (err) {
      if (!ctrl.signal.aborted)
        setError(
          err instanceof ReferenceTransferError
            ? err.message
            : "转入失败，请检查网络连接后重试。",
        );
    } finally {
      active.current = null;
      if (!ctrl.signal.aborted) setBusy(false);
    }
  }
  return (
    <div className="media-transfer">
      {error && <p role="alert">{error}</p>}
      <button
        className="media-chat-action"
        type="button"
        disabled={disabled || busy}
        onClick={transfer}
      >
        {busy ? "正在转入…" : inReferencePicker() ? "添加引用" : children}
      </button>
    </div>
  );
}
