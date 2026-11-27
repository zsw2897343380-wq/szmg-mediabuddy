import { request } from "../request";

export type SharedCategoryKind = "skills" | "experts";

export interface SharedCategory {
  category_id: string;
  category_key: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
}

const path = (kind: SharedCategoryKind) => `/shared-categories/${kind}`;

export const sharedCategoriesApi = {
  list: (kind: SharedCategoryKind) =>
    request<SharedCategory[]>(path(kind), { cache: "no-store" }),
  create: (kind: SharedCategoryKind, name: string, parentId?: string) =>
    request<SharedCategory>(path(kind), {
      method: "POST",
      body: JSON.stringify({ name, parent_id: parentId ?? null }),
    }),
  rename: (kind: SharedCategoryKind, categoryId: string, name: string) =>
    request<SharedCategory[]>(
      `${path(kind)}/${encodeURIComponent(categoryId)}`,
      {
        method: "PUT",
        body: JSON.stringify({ name }),
      },
    ),
  reorder: (
    kind: SharedCategoryKind,
    parentId: string | null,
    categoryIds: string[],
  ) =>
    request<SharedCategory[]>(`${path(kind)}/order`, {
      method: "PUT",
      body: JSON.stringify({ parent_id: parentId, category_ids: categoryIds }),
    }),
  remove: (kind: SharedCategoryKind, categoryId: string) =>
    request<void>(`${path(kind)}/${encodeURIComponent(categoryId)}`, {
      method: "DELETE",
    }),
};
