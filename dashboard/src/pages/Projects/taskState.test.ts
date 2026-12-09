import { describe, expect, it } from "vitest";
import type { OctopThread } from "../../api/modules/octopThreads";
import { projectTaskState } from "./taskState";

describe("projectTaskState", () => {
  const thread: OctopThread = {
    thread_id: "task",
    title: null,
    channel_type: "dashboard",
    session_key: "key",
    last_active: 0,
    created_at: 0,
  };
  it("shows a waiting task even when its stream is still active", () => {
    expect(
      projectTaskState({ ...thread, awaiting_user: true, turn_active: true }),
    ).toBe("waiting");
    expect(projectTaskState({ ...thread, turn_active: true })).toBe("running");
  });
  it("distinguishes empty tasks without interpreting an idle turn as successful", () => {
    expect(projectTaskState({ ...thread, has_messages: false })).toBe("new");
    expect(projectTaskState({ ...thread, has_messages: true })).toBe("history");
  });
});
