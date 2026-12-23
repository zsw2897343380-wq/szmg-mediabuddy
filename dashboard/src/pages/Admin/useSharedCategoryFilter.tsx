import { Cascader } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { SharedCategory } from "../../api/modules/sharedCategories";

export function useSharedCategoryFilter(categories: SharedCategory[]) {
  const { t } = useTranslation();
  const [path, setPath] = useState<string[]>([]);
  const uncategorized = {
    value: "",
    label: t("capabilityCenter.uncategorized"),
  };
  const options = categories
    .filter((root) => root.parent_id === null)
    .map((root) => ({
      value: root.category_key,
      label: root.name,
      children: [
        ...categories
          .filter((child) => child.parent_id === root.category_id)
          .map((child) => ({ value: child.category_key, label: child.name })),
        uncategorized,
      ],
    }));

  return {
    categoryFilter: (
      <Cascader
        aria-label={t("sharedCategories.all")}
        placeholder={t("sharedCategories.all")}
        style={{ width: 260, maxWidth: "100%" }}
        options={[...options, uncategorized]}
        value={path}
        onChange={(value) => setPath(value ?? [])}
        changeOnSelect
        allowClear
      />
    ),
    matchesCategory: (row: { primary_category: string; category: string }) =>
      (path[0] === undefined || row.primary_category === path[0]) &&
      (path[1] === undefined || row.category === path[1]),
    clearCategory: () => setPath([]),
  };
}
