import type { OctopThread } from "../../api/modules/octopThreads";

/** A stopped stream does not prove that a task succeeded. */
export function projectTaskState(
  thread: OctopThread,
): "waiting" | "running" | "new" | "history" {
  if (thread.awaiting_user) return "waiting";
  if (thread.turn_active) return "running";
  return thread.has_messages === false ? "new" : "history";
}
