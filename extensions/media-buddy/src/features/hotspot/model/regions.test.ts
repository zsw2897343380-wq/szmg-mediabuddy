import { expect, it } from "vitest";
import { citiesFor, provinces } from "./regions";

it("limits city choices to the selected province", () => {
  expect(citiesFor("")).toEqual([]);
  expect(provinces).toHaveLength(34);
  for (const province of provinces)
    expect(citiesFor(province).length).toBeGreaterThan(0);
  expect(citiesFor("广东省")).toContain("深圳市");
  expect(citiesFor("浙江省")).not.toContain("深圳市");
  expect(citiesFor("重庆市")).toEqual(["重庆市"]);
  expect(citiesFor("湖北省")).toContain("仙桃市");
});
