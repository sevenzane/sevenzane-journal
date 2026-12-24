import { DEFAULT_FILTER, filterCatalog, type CatalogItem } from "./catalog";

export interface DiscoveryItem {
  kind: "category" | "subcategory" | "tag" | "series";
  label: "matchCategory" | "matchSubcategory" | "matchTag" | "matchSeries";
  title: string;
  url: string;
  count: number;
  parentName?: string;
}

export interface Heading {
  id: string;
  text: string;
  level: 2 | 3;
}

export interface ArticleHit {
  url: string;
  excerpt: string;
  content?: string;
  meta: { title: string };
}

export function quickLinks() {
  return (["articles", "topics", "series", "archive"] as const).map(
    (title) => ({
      kind: "quick" as const,
      label: "quickLinks" as const,
      title,
      url: "/" + title + "/",
    }),
  );
}

export type Destination =
  | DiscoveryItem
  | ReturnType<typeof quickLinks>[number]
  | { kind: "recent"; label: "recentlyViewed"; title: string; url: string }
  | {
      kind: "heading";
      label: "matchHeading";
      title: string;
      url: string;
      level: 2 | 3;
    }
  | {
      kind: "article";
      label: "matchArticle";
      title: string;
      url: string;
      hit: ArticleHit;
    };

const words = (text: string): string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

// A complete label outranks an opening phrase, then unordered token prefixes.
// A quoted phrase must occur as consecutive whole words.
function relevance(title: string, query: string) {
  const tokens = words(query);
  const parts = words(title);
  if (!tokens.length) return 0;
  const phrase = tokens.join(" ");
  const name = parts.join(" ");
  if (name === phrase) return 4;
  if (/^".*"$/s.test(query.trim()))
    return (" " + name + " ").includes(" " + phrase + " ") ? 2 : 0;
  if (name.startsWith(phrase)) return 3;
  if (!tokens.every((token) => parts.some((word) => word.startsWith(token))))
    return 0;
  return tokens.every((token) => parts.includes(token)) ? 2 : 1;
}

export function matchTaxonomy(items: readonly DiscoveryItem[], query: string) {
  return items
    .map((item) => ({ item, score: relevance(item.title, query) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || b.item.count - a.item.count)
    .map(({ item }) => item);
}

export function headingResults(headings: readonly Heading[], query = "") {
  return headings.flatMap(({ id, text, level }) => {
    const title = text.trim().replace(/\s+/g, " ");
    if (!id || !title || (query && !relevance(title, query))) return [];
    return [
      {
        kind: "heading" as const,
        label: "matchHeading" as const,
        title,
        level,
        url: "#" + encodeURIComponent(id),
      },
    ];
  });
}

function resolveIds(catalog: readonly CatalogItem[], ids: readonly string[]) {
  const byId = new Map(catalog.map((item) => [item.id, item]));
  return [...new Set(ids)].flatMap((id) => byId.get(id) ?? []);
}

export function emptyResults(
  headings: readonly Heading[],
  catalog: readonly CatalogItem[],
  recent: readonly string[],
): Destination[] {
  return [
    ...headingResults(headings),
    ...resolveIds(catalog, recent)
      .slice(0, 6)
      .map(({ title, url }) => ({
        kind: "recent" as const,
        label: "recentlyViewed" as const,
        title,
        url,
      })),
    ...quickLinks(),
  ];
}

export function bookmarkResults(
  catalog: readonly CatalogItem[],
  saved: readonly string[],
  query: string,
) {
  return filterCatalog(resolveIds(catalog, saved), {
    ...DEFAULT_FILTER,
    query,
  });
}

export function mixedResults(
  hits: readonly ArticleHit[],
  taxonomy: readonly DiscoveryItem[],
  headings: readonly Heading[],
  query: string,
) {
  const topics = matchTaxonomy(taxonomy, query);
  const sections = headingResults(headings, query);
  const rows: Destination[] = [
    ...hits.map((hit) => ({
      kind: "article" as const,
      label: "matchArticle" as const,
      title: hit.meta.title,
      url: hit.url,
      hit,
    })),
    ...topics,
    ...sections,
  ];
  return { rows, topics: topics.length, sections: sections.length };
}

// With a local scope, suggest only labels that can still produce a match
// without changing the reader's filters or leaving their saved articles.
export function suggestions(
  items: readonly DiscoveryItem[],
  query: string,
  scope?: readonly CatalogItem[],
) {
  const allowed =
    scope &&
    new Set(
      scope.flatMap((item) => [
        item.category,
        item.subcategory,
        item.seriesTitle,
        ...item.tags,
      ]),
    );
  const tokens = words(query);
  const labels = new Map<
    string,
    { title: string; score: number; count: number }
  >();
  for (const item of items) {
    const title = item.title.trim();
    const key = title.toLowerCase();
    if (
      !title ||
      key === query.trim().toLowerCase() ||
      item.count <= 0 ||
      (allowed && !allowed.has(title))
    )
      continue;
    // A tag and subcategory may describe the very same set of posts.
    if ((labels.get(key)?.count ?? 0) >= item.count) continue;
    const parts = words(title);
    const overlap = tokens.filter((token) =>
      parts.some((part) => part.startsWith(token) || token.startsWith(part)),
    ).length;
    labels.set(key, {
      title,
      score: relevance(title, query) + overlap,
      count: item.count,
    });
  }
  return [...labels.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.count - a.count ||
        a.title.localeCompare(b.title, "en"),
    )
    .slice(0, 4)
    .map(({ title }) => title);
}
