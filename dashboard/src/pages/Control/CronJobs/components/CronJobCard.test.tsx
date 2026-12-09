import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { CronJobSpecOutput } from "../../../../api/types";
import { CronJobCard } from "./CronJobCard";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
afterEach(cleanup);
const job: CronJobSpecOutput = {
  id: "brief",
  name: "早间选题",
  enabled: true,
  schedule: { type: "cron", cron: "0 9 * * *" },
  request: { input: "整理新闻线索" },
  dispatch: { type: "channel", target: { user_id: "1", session_id: "latest" } },
};

it("keeps main's enabled-job edit restriction and opens details", () => {
  const onDetail = vi.fn();
  const onToggleEnabled = vi.fn();
  const onOpenRuns = vi.fn();
  render(
    <CronJobCard
      job={job}
      timeZone="Asia/Shanghai"
      onDetail={onDetail}
      onToggleEnabled={onToggleEnabled}
      onExecuteNow={vi.fn()}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
      onOpenRuns={onOpenRuns}
    />,
  );
  expect(
    (screen.getByRole("button", { name: "common.edit" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "早间选题" }));
  expect(onDetail).toHaveBeenCalledWith(job);
  fireEvent.click(screen.getByRole("switch", { name: "common.disable" }));
  expect(onToggleEnabled).toHaveBeenCalledWith(job);
  fireEvent.click(screen.getByRole("button", { name: "cronJobs.runs.open" }));
  expect(onOpenRuns).toHaveBeenCalledWith(job);
});

it("edits a paused task through the existing callback", () => {
  const paused = { ...job, enabled: false };
  const onEdit = vi.fn();
  render(
    <CronJobCard
      job={paused}
      timeZone="Asia/Shanghai"
      onDetail={vi.fn()}
      onToggleEnabled={vi.fn()}
      onExecuteNow={vi.fn()}
      onEdit={onEdit}
      onDelete={vi.fn()}
      onOpenRuns={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "common.edit" }));
  expect(onEdit).toHaveBeenCalledWith(paused);
});
