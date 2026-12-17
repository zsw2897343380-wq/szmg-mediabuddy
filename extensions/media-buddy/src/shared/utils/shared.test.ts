import { describe, expect, it } from "vitest";
import { formatNumber, formatSize } from "./format";
import { parseJsonArray } from "./json";

describe("shared format utils", () => {
  it("formats large numbers with Chinese units", () => {
    expect(formatNumber(null)).toBe("—");
    expect(formatNumber(undefined)).toBe("—");
    expect(formatNumber(Number.NaN)).toBe("—");
    expect(formatNumber(999)).toBe("999");
    expect(formatNumber(12_345)).toBe("1.2万");
    expect(formatNumber(123_456_789)).toBe("1.2亿");
  });

  it("formats byte sizes", () => {
    expect(formatSize(undefined)).toBe("—");
    expect(formatSize(0)).toBe("—");
    expect(formatSize(512)).toBe("512 B");
    expect(formatSize(2048)).toBe("2 KB");
    expect(formatSize(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(formatSize(2 * 1024 * 1024 * 1024)).toBe("2.00 GB");
  });

  it("parses JSON arrays defensively", () => {
    expect(parseJsonArray('["a","b"]', [])).toEqual(["a", "b"]);
    expect(parseJsonArray('{"a":1}', [])).toEqual([]);
    expect(parseJsonArray("broken", ["fallback"])).toEqual(["fallback"]);
    expect(parseJsonArray(undefined, ["fallback"])).toEqual(["fallback"]);
  });
});
