import { it, expect } from "vitest";
import {
  isPendingStatus,
  mergeVoices,
  normalizePagedResult,
  taskInput,
} from "./studio.utils";

const form = {
  name: "样片",
  script: "播报",
  speed: "1",
  scriptId: "2119650399324590081",
};
const voice = { name: "音色", id: "1", timbreNo: "voice" };
const human = { name: "主播", id: "2", digitalHumanNo: "avatar", type: "2D" };
const video = {
  ...taskInput(form, voice),
  digitalHumanId: "2",
  digitalHumanName: "主播",
  videoHumanId: "avatar",
  mode: "2D",
};

it("maps business and algorithm IDs without rounding long IDs", () => {
  expect(taskInput(form, voice, human)).toEqual(video);
  expect(video).toMatchObject({ scriptId: form.scriptId, timbreKey: "voice" });
  expect(taskInput(form, voice)).not.toHaveProperty("videoHumanId");
  expect(() => taskInput({ ...form, script: " " }, voice)).toThrow();
});

it("detects pending progress statuses", () => {
  expect(isPendingStatus("COMMIT")).toBe(true);
  expect(isPendingStatus("MAKING")).toBe(true);
  expect(isPendingStatus("SUCCESS")).toBe(false);
  expect(isPendingStatus("FAIL")).toBe(false);
  expect(isPendingStatus(undefined)).toBe(false);
});

it("merges linked voices and removes duplicates", () => {
  expect(
    mergeVoices([voice], [voice, { ...voice, id: "2", name: "音色二" }]),
  ).toEqual([voice, { ...voice, id: "2", name: "音色二" }]);
  expect(mergeVoices(undefined, undefined)).toEqual([]);
});

it("normalizes server-paginated and unpaginated page results", () => {
  const allRows = Array.from({ length: 25 }, (_, index) => ({
    id: String(index + 1),
  }));

  // 服务端已按 10 条分页：直接使用当前页返回行
  const paged = normalizePagedResult(
    { total: 25, rows: allRows.slice(10, 20) },
    2,
    10,
  );
  expect(paged.rows.map((row) => row.id)).toEqual(
    Array.from({ length: 10 }, (_, index) => String(index + 11)),
  );
  expect(paged.total).toBe(25);

  // 服务端忽略分页返回全量：前端按页码截取
  const unpaginated = normalizePagedResult({ total: 25, rows: allRows }, 2, 10);
  expect(unpaginated.rows.map((row) => row.id)).toEqual(
    Array.from({ length: 10 }, (_, index) => String(index + 11)),
  );
  expect(unpaginated.total).toBe(25);

  const lastPage = normalizePagedResult({ total: 25, rows: allRows }, 3, 10);
  expect(lastPage.rows.map((row) => row.id)).toEqual([
    "21",
    "22",
    "23",
    "24",
    "25",
  ]);
  expect(normalizePagedResult({ total: 0, rows: [] }, 1, 10).total).toBe(0);
});
