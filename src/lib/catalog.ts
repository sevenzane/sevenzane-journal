export const sortKeys = ["newest", "oldest", "updated", "reading"] as const;
export type SortKey = (typeof sortKeys)[number];

export interface CatalogItem {
  id: string;
  url: string;
  title: string;
  description: string;
  category: string;
  categorySlug: string;
  tags: string[];
  tagSlugs: string[];
  series?: string;
  seriesTitle?: string;
  seriesOrder?: number;
  publishedAt: number;
  updatedAt: number;
  minutes: number;
  sample: boolean;
  draft: boolean;
}

export interface FilterState {
  query: string;
  category: string;
  tags: string[];
  sort: SortKey;
}

export const DEFAULT_FILTER: FilterState = {
  query: "",
  category: "",
  tags: [],
  sort: "newest",
};

export function filterCatalog(
  items: readonly CatalogItem[],
  state: Pick<FilterState, "query" | "category" | "tags">,
): CatalogItem[] {
  const query = state.query.trim().toLowerCase();
  return items.filter(
    (item) =>
      (!state.category || item.categorySlug === state.category) &&
      state.tags.every((tag) => item.tagSlugs.includes(tag)) &&
      (!query ||
        [
          item.title,
          item.description,
          item.category,
          ...item.tags,
          item.seriesTitle,
        ].some((field) => field?.toLowerCase().includes(query))),
  );
}

export function sortCatalog(
  items: readonly CatalogItem[],
  sort: SortKey,
): CatalogItem[] {
  return [...items].sort((a, b) => {
    if (sort === "updated" && a.updatedAt !== b.updatedAt)
      return b.updatedAt - a.updatedAt;
    if (sort === "reading" && a.minutes !== b.minutes)
      return a.minutes - b.minutes;
    return (
      (sort === "oldest"
        ? a.publishedAt - b.publishedAt
        : b.publishedAt - a.publishedAt) || a.id.localeCompare(b.id)
    );
  });
}

export function queryCatalog(
  items: readonly CatalogItem[],
  state: FilterState,
) {
  return sortCatalog(filterCatalog(items, state), state.sort);
}

export function parseFilterParams(
  search: string,
  validCategories?: Set<string>,
  validTags?: Set<string>,
): FilterState {
  const params = new URLSearchParams(search);
  const category = params.get("category") ?? "";
  const tags = (params.get("tags") ?? "")
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag && (!validTags || validTags.has(tag)));
  const sort = params.get("sort");
  return {
    query: params.get("q")?.trim() ?? "",
    category: !validCategories || validCategories.has(category) ? category : "",
    tags: [...new Set(tags)],
    sort: sortKeys.find((key) => key === sort) ?? DEFAULT_FILTER.sort,
  };
}

export function toFilterSearch(state: FilterState): string {
  const params = new URLSearchParams();
  if (state.query.trim()) params.set("q", state.query.trim());
  if (state.category) params.set("category", state.category);
  if (state.tags.length) params.set("tags", state.tags.join(","));
  if (state.sort !== DEFAULT_FILTER.sort) params.set("sort", state.sort);
  return params.size ? "?" + params.toString().replaceAll("%2C", ",") : "";
}
