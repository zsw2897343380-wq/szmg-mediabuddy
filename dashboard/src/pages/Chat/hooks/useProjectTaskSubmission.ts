import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

export interface ProjectTaskSubmission {
  agentId: string;
  threadId: string;
  text: string;
}

/** Consume only an explicit project submission, never a plain history link. */
export function useProjectTaskSubmission({
  agentId,
  threadId,
  ready,
  hasActivity,
  onSend,
  onRejected,
}: {
  agentId: string | null | undefined;
  threadId: string | null;
  ready: boolean;
  hasActivity: boolean;
  onSend: (text: string) => boolean;
  onRejected: (text: string) => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const consumed = useRef<ProjectTaskSubmission | null>(null);
  const state = location.state as {
    projectTask?: ProjectTaskSubmission;
  } | null;
  const submission = state?.projectTask;
  const matches = Boolean(
    submission?.text.trim() &&
      submission.agentId === agentId &&
      submission.threadId === threadId,
  );

  useEffect(() => {
    if (!matches || !submission || !ready || consumed.current === submission)
      return;
    // Consume before sending: StrictMode, rerenders and refresh must not replay
    // the first message. Existing history also guards a restored router entry.
    consumed.current = submission;
    navigate(location.pathname, { replace: true, state: null });
    if (!hasActivity && !onSend(submission.text)) onRejected(submission.text);
  }, [
    matches,
    submission,
    ready,
    hasActivity,
    onSend,
    onRejected,
    navigate,
    location.pathname,
  ]);

  return matches && consumed.current !== submission;
}
