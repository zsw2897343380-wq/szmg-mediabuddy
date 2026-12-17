import { describe, expect, it } from "vitest";
import { INITIAL_HOTSPOT_FILTERS } from "./constants";
import { buildHotspotListParams, getHotspotLevelTone } from "./hotspot.utils";

describe("hotspot model utils", () => {
  it("maps event levels to badge tones", () => {
    expect(getHotspotLevelTone("S+")).toBe("red");
    expect(getHotspotLevelTone("S")).toBe("red");
    expect(getHotspotLevelTone("A")).toBe("amber");
    expect(getHotspotLevelTone("B")).toBe("blue");
    expect(getHotspotLevelTone(undefined)).toBe("neutral");
  });

  it("keeps search-only and forecast-only params separated by mode", () => {
    const filters = {
      ...INITIAL_HOTSPOT_FILTERS,
      keyword: "AI",
      industry: "tech",
      forecastType: "rising",
      timeWindow: "24h",
      pageNum: 2,
    };

    expect(buildHotspotListParams("search", filters, 9)).toMatchObject({
      pageNum: 2,
      pageSize: 9,
      keyword: "AI",
      industry: "tech",
      forecastType: "",
      timeWindow: "",
    });

    expect(buildHotspotListParams("forecast", filters, 9)).toMatchObject({
      keyword: "",
      forecastType: "rising",
      timeWindow: "24h",
      industry: "tech",
    });
  });
});
