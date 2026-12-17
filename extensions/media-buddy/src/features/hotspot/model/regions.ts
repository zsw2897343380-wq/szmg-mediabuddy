import { areaList } from "@vant/area-data";

export const provinces = Object.values(areaList.province_list);

export function citiesFor(province: string): string[] {
  const code = Object.keys(areaList.province_list).find(
    (key) => areaList.province_list[key] === province,
  );
  if (!code) return [];
  // 直辖市以市名查询，重庆的“县”分组不是城市。
  if (province.endsWith("市")) return [province];
  return Object.entries(areaList.city_list)
    .filter(([id]) => id.startsWith(code.slice(0, 2)))
    .flatMap(([id, name]) =>
      name.includes("直辖县")
        ? Object.entries(areaList.county_list)
            .filter(([county]) => county.startsWith(id.slice(0, 4)))
            .map(([, countyName]) => countyName)
        : [name],
    );
}
