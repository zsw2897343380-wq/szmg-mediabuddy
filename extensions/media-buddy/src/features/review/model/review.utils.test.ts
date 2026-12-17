import { describe, expect, it } from "vitest";
import {
  countRowsByFlowStatus,
  formatTimepoint,
  getCommentTypeLabel,
  getCurrentReviewNode,
  getFlowDisplayStatus,
  getFlowLabel,
  getFlowTone,
  sortCommentsByTime,
  unwrapReviewPage,
} from "./review.utils";

describe("review model utils", () => {
  it("unwraps paginated payloads across nested response shapes", () => {
    expect(
      unwrapReviewPage({ code: 200, data: { total: 2, rows: [{}, {}] } }),
    ).toEqual({
      total: 2,
      rows: [{}, {}],
    });

    expect(
      unwrapReviewPage({
        code: 200,
        data: { code: 200, data: { total: 1, rows: [{ id: "a" }] } },
      }),
    ).toEqual({
      total: 1,
      rows: [{ id: "a" }],
    });

    expect(
      unwrapReviewPage({ code: 200, data: { rows: [{}, {}] } }).total,
    ).toBe(2);
    expect(unwrapReviewPage(null)).toEqual({ total: 0, rows: [] });
    expect(unwrapReviewPage({ data: "invalid" })).toEqual({
      total: 0,
      rows: [],
    });
  });

  it("maps flow statuses to tones, labels and list badge text", () => {
    expect(getFlowTone("approved")).toBe("green");
    expect(getFlowTone("rejected")).toBe("red");
    expect(getFlowTone("waiting")).toBe("amber");
    expect(getFlowTone("processing")).toBe("blue");
    expect(getFlowTone(undefined)).toBe("neutral");

    expect(getFlowLabel({ flowStatus: "pass" })).toBe("已通过");
    expect(getFlowLabel({ flowStatus: "back" })).toBe("已驳回");
    expect(getFlowLabel({ flowStatus: "pending" })).toBe("待处理");
    expect(getFlowLabel({ flowStatusName: "自定义节点" })).toBe("自定义节点");

    expect(getFlowDisplayStatus("waiting")).toBe("待审核");
    expect(getFlowDisplayStatus("pass")).toBe("已通过");
    expect(getFlowDisplayStatus("processing")).toBe("处理中");
    expect(getFlowDisplayStatus(undefined)).toBe("未发起");
    expect(getFlowDisplayStatus("custom")).toBe("custom");
  });

  it("formats time points and comment types", () => {
    expect(formatTimepoint(undefined)).toBe("00:00");
    expect(formatTimepoint(9.9)).toBe("00:09");
    expect(formatTimepoint(65)).toBe("01:05");
    expect(formatTimepoint(-3)).toBe("00:00");

    expect(getCommentTypeLabel("1")).toBe("建议");
    expect(getCommentTypeLabel("2")).toBe("提示");
    expect(getCommentTypeLabel("3")).toBe("修改");
    expect(getCommentTypeLabel(undefined)).toBe("评论");
  });

  it("resolves the current review node and sorts comments by time", () => {
    const statusNode = { nodeCode: "editor", flowStatus: "waiting" };
    expect(getCurrentReviewNode(null)).toBeNull();
    expect(
      getCurrentReviewNode({
        nodeStatusVo: statusNode,
        flowHisTaskVos: [{ nodeCode: "history", flowStatus: "todo" }],
      }),
    ).toEqual(statusNode);
    expect(
      getCurrentReviewNode({
        nodeStatusVo: null,
        flowHisTaskVos: [
          { nodeCode: "first", flowStatus: "pass" },
          { nodeCode: "second", flowStatus: "todo" },
        ],
      }),
    ).toEqual({ nodeCode: "second", flowStatus: "todo" });
    expect(
      getCurrentReviewNode({ nodeStatusVo: null, flowHisTaskVos: [] }),
    ).toBeNull();

    expect(
      sortCommentsByTime([
        { id: "b", timePoint: 12.5 },
        { id: "a", timePoint: 3 },
        { id: "c" },
      ]).map((comment) => comment.id),
    ).toEqual(["c", "a", "b"]);
  });

  it("counts rows by normalized flow status", () => {
    const rows = [
      { nodeStatusVo: { flowStatus: "waiting" } },
      { nodeStatusVo: { flowStatus: "WAITING" } },
      { nodeStatusVo: { flowStatus: "pass" } },
      { nodeStatusVo: null },
      {},
    ];
    expect(countRowsByFlowStatus(rows, "waiting")).toBe(2);
    expect(countRowsByFlowStatus(rows, "pass")).toBe(1);
    expect(countRowsByFlowStatus(rows, "rejected")).toBe(0);
  });
});
