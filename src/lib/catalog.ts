export const sortKeys = ["newest", "oldest", "updated", "reading"] as const;
export type SortKey = (typeof sortKeys)[number];

export interface CatalogItem {
  id: string;
  url: string;
  title: string;
  description: string;
  category: string;
  categorySlug: string;
  subcategory?: string;
  subcategorySlug?: string;
  tags: string[];
  tagSlugs: string[];
  series?: string;
  seriesTitle?: string;
  seriesOrder?: number;
  publishedAt: number;
  updatedAt: number;
  minutes: number;
  sample: boolean;
}

export interface FilterState {
  query: string;
  category: string;
  subcategory: string;
  tags: string[];
  sort: SortKey;
  bookmarked?: boolean;
}

export const DEFAULT_FILTER: FilterState = {
  query: "",
  category: "",
  subcategory: "",
  tags: [],
  sort: "newest",
  bookmarked: false,
};

export function filterCatalog(
  items: readonly CatalogItem[],
  state: Pick<FilterState, "query" | "category" | "subcategory" | "tags" | "bookmarked">,
  bookmarks?: ReadonlySet<string>,
): CatalogItem[] {
  const query = state.query.trim().toLowerCase();
  return items.filter(
    (item) =>
      (!state.bookmarked || bookmarks?.has(item.id)) &&
      (!state.category || item.categorySlug === state.category) &&
      (!state.subcategory || item.subcategorySlug === state.subcategory) &&
      state.tags.every((tag) => item.tagSlugs.includes(tag)) &&
      (!query ||
        [
          item.title,
          item.description,
          item.category,
          item.subcategory,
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
  bookmarks?: ReadonlySet<string>,
) {
  return sortCatalog(filterCatalog(items, state, bookmarks), state.sort);
}

export function hasActiveFilters(
  state: FilterState,
  scope: CatalogScope = {},
): boolean {
  return (
    !!state.bookmarked ||
    state.query.trim().length > 0 ||
    (!!state.category && !scope.category) ||
    (!!state.subcategory && !scope.subcategory) ||
    state.tags.some((tag) => tag !== scope.tag)
  );
}

export function parseFilterParams(
  search: string,
  validCategories?: Set<string>,
  validTags?: Set<string>,
  validSubcategories?: Set<string>,
): FilterState {
  const params = new URLSearchParams(search);
  const category = params.get("category") ?? "";
  const subcategory = params.get("subcategory") ?? "";
  const tags = (params.get("tags") ?? "")
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag && (!validTags || validTags.has(tag)));
  const sort = params.get("sort");
  return {
    bookmarked: params.get("bookmarked") === "1",
    query: params.get("q")?.trim() ?? "",
    category: !validCategories || validCategories.has(category) ? category : "",
    subcategory:
      !validSubcategories || validSubcategories.has(subcategory)
        ? subcategory
        : "",
    tags: [...new Set(tags)],
    sort: sortKeys.find((key) => key === sort) ?? DEFAULT_FILTER.sort,
  };
}

export interface CatalogScope {
  category?: string;
  subcategory?: string;
  tag?: string;
}

export function toFilterSearch(
  state: FilterState,
  scope: CatalogScope = {},
): string {
  const params = new URLSearchParams();
  if (state.query.trim()) params.set("q", state.query.trim());
  if (state.category && !scope.category) params.set("category", state.category);
  if (state.subcategory && !scope.subcategory)
    params.set("subcategory", state.subcategory);
  const tags = state.tags.filter((tag) => tag !== scope.tag);
  if (tags.length) params.set("tags", tags.join(","));
  if (state.bookmarked) params.set("bookmarked", "1");
  if (state.sort !== DEFAULT_FILTER.sort) params.set("sort", state.sort);
  return params.size ? "?" + params.toString().replaceAll("%2C", ",") : "";
}
