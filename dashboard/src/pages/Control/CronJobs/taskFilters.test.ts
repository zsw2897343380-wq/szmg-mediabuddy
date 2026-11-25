import { describe, expect, it } from "vitest";
import type { CronJobSpecOutput } from "../../../api/types";
import { filterCronJobs } from "./taskFilters";

const jobs: CronJobSpecOutput[] = [
  {
    id: "news",
    name: "News briefing",
    enabled: true,
    schedule: { type: "cron", cron: "0 9 * * *" },
    request: { input: "核查来源" },
    dispatch: {
      type: "channel",
      target: { user_id: "1", session_id: "latest" },
    },
  },
  {
    id: "video",
    name: "视频脚本",
    enabled: false,
    schedule: { type: "cron", cron: "0 10 * * *" },
    task_type: "text",
    text: "检查字幕",
    dispatch: {
      type: "channel",
      target: { user_id: "1", session_id: "latest" },
    },
  },
];

describe("MediaBuddy task filters", () => {
  it("filters enabled and paused tasks without mutating API results", () => {
    expect(filterCronJobs(jobs, "enabled", "").map((job) => job.id)).toEqual([
      "news",
    ]);
    expect(filterCronJobs(jobs, "paused", "").map((job) => job.id)).toEqual([
      "video",
    ]);
    expect(jobs).toHaveLength(2);
  });
  it("searches names and both prompt formats", () => {
    expect(filterCronJobs(jobs, "all", " NEWS ")).toEqual([jobs[0]]);
    expect(filterCronJobs(jobs, "all", "来源")).toEqual([jobs[0]]);
    expect(filterCronJobs(jobs, "all", "字幕")).toEqual([jobs[1]]);
    expect(filterCronJobs(jobs, "enabled", "字幕")).toEqual([]);
  });
});
