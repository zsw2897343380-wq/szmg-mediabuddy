import { Activity, ChevronRight, RefreshCw } from "lucide-react";
import { useState } from "react";
import {
  ErrorBanner,
  Pagination,
  Panel,
  SelectMenu,
  type SelectOption,
} from "@/components/ui";
import type { UseAsyncDataResult } from "@/hooks/useAsyncData";
import type { PageResult } from "@/shared/types/api";
import {
  RECORD_STATUS_LABELS,
  RECORD_STATUS_OPTIONS,
  STUDIO_RECORD_PAGE_SIZE,
} from "../model/constants";
import { fields } from "../model/studio.utils";
import type { HistoryItem, StudioQuery } from "../model/types";
import { StudioInputs } from "./StudioInputs";

const PROCESS_OPTIONS: SelectOption[] = [
  { value: "", label: "全部状态" },
  ...RECORD_STATUS_OPTIONS.map((option) => ({
    value: option.value,
    label: option.label,
  })),
];

type StudioHistoryPanelProps = {
  video: boolean;
  records: UseAsyncDataResult<PageResult<HistoryItem>>;
  page: number;
  busy: boolean;
  onPageChange: (page: number) => void;
  onSearch: (query: StudioQuery) => void;
  onReset: () => void;
  onOpen: (taskId: string, item?: HistoryItem) => void;
};

export function StudioHistoryPanel({
  video,
  records,
  page,
  busy,
  onPageChange,
  onSearch,
  onReset,
  onOpen,
}: StudioHistoryPanelProps) {
  const [process, setProcess] = useState("");

  return (
    <Panel id="studio-history">
      <div className="studio-line">
        <h2>{video ? "视频" : "配音"}记录</h2>
        <button
          className="btn btn-ghost"
          disabled={records.loading}
          onClick={() => void records.refresh()}
        >
          <RefreshCw size={14} />
          刷新
        </button>
      </div>
      <form
        className="studio-stack record-filter"
        onSubmit={(event) => {
          event.preventDefault();
          onSearch(fields(event.currentTarget));
        }}
        onReset={() => {
          setProcess("");
          onReset();
        }}
      >
        <div className="studio-fields">
          <input name="fileName" placeholder="文件名" aria-label="文件名" />
          <SelectMenu
            name="process"
            value={process}
            options={PROCESS_OPTIONS}
            onChange={setProcess}
            ariaLabel="制作状态"
            icon={<Activity size={15} />}
            active={process !== ""}
          />
        </div>
        <details>
          <summary>更多筛选</summary>
          <StudioInputs
            items={{
              taskId: "任务 ID",
              operatorName: "操作人",
              operatorId: "操作人 ID",
              userId: "用户 ID",
              putStatus: "入库状态码",
            }}
          />
        </details>
        <div className="studio-line">
          <button type="reset" className="text-btn">
            重置
          </button>
          <button className="btn btn-ghost">查询记录</button>
        </div>
      </form>
      {records.error ? (
        <ErrorBanner message={records.error} />
      ) : records.loading ? (
        <span>读取中…</span>
      ) : (
        <>
          {!records.data?.rows.length && <p>暂无匹配记录</p>}
          {records.data?.rows.map((item) => (
            <button
              type="button"
              className="studio-record"
              key={item.id}
              disabled={busy || !item.taskId}
              onClick={() => onOpen(item.taskId, item)}
            >
              <span>
                <strong>{item.fileName || item.taskId || "未命名"}</strong>
                <small>
                  {item.createTime} {item.operatorName}
                </small>
              </span>
              <span className="record-status" data-state={item.process}>
                {RECORD_STATUS_LABELS[item.process] || "查看"}
                <ChevronRight size={15} />
              </span>
            </button>
          ))}
          <Pagination
            page={page}
            pageSize={STUDIO_RECORD_PAGE_SIZE}
            total={records.data?.total ?? 0}
            onChange={onPageChange}
          />
        </>
      )}
    </Panel>
  );
}
