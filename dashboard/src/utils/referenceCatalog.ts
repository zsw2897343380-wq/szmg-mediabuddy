export type ReferenceKind = keyof typeof referenceCatalog;
export const referenceCatalog = {
  library: null,
  project: null,
  plan: null,
  hotspot: "hotspot",
  news: "news",
  review: "review",
  dubbing: "studio",
} as const;
