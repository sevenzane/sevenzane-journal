import type { CatalogItem } from "./catalog";
import { pair, type Copy } from "./i18n";
import type { CollectionEntry } from "astro:content";
export type Post = CollectionEntry<"articles">;
export const url = (post: Post) => `/articles/${post.id}/`;
export const sourceUrl = (post: Post) => `/articles/${post.id}.md`;
export function minutes(post: Post) {
  const text = (post.body ?? "")
    .replace(/^import .*$/gm, "")
    .replace(/<\/?[A-Za-z][^>]*>/g, "");
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const words =
    text.replace(/\p{Script=Han}/gu, " ").match(/\S+/g)?.length ?? 0;
  return Math.max(1, Math.ceil(words / 210 + han / 350));
}
export const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
type Kind = "categories" | "tags";
export const topicUrl = (kind: Kind, name: string) =>
  `/topics/${kind}/${slug(name)}/`;
export const categoryUrl = (category: string, subcategory?: string) =>
  topicUrl("categories", category) +
  (subcategory ? slug(subcategory) + "/" : "");

// Discovery metadata keyed by category slug, so reordering or adding categories
// never changes an established icon. Unknown categories keep the folder icon
// and omit the description instead of inventing one.
type CategoryIcon = "network" | "layers" | "cube" | "folder";
export interface CategoryMeta {
  icon: CategoryIcon;
  description?: Copy;
}
const categoryInfo: Record<string, CategoryMeta> = {
  "ai-agents": {
    icon: "network",
    description: pair(
      "Tool contracts, retries and the loops that keep agents reliable.",
      "工具契约、重试策略，以及让智能体保持可靠的循环。",
    ),
  },
  "llm-systems": {
    icon: "layers",
    description: pair(
      "Prefill, decode and the memory cost of serving language models.",
      "预填充、解码，以及服务语言模型的显存开销。",
    ),
  },
  "machine-learning": {
    icon: "cube",
    description: pair(
      "How networks learn: gradients, schedules and optimization.",
      "网络如何学习：梯度、学习率调度与优化。",
    ),
  },
};
export const categoryMeta = (categorySlug: string): CategoryMeta =>
  categoryInfo[categorySlug] ?? { icon: "folder" };
const seriesInfo: Record<
  string,
  {
    title: string;
    description: string;
    status?: string;
    prerequisites?: string[];
  }
> = {
  "neural-optimization": {
    title: "Neural Optimization",
    description:
      "From a single gradient step to a training schedule, explore how neural networks learn.",
  },
};
export const seriesTitle = (id: string) =>
  seriesInfo[id]?.title ?? id.replaceAll("-", " ");
export function catalogOf(posts: Post[]): CatalogItem[] {
  return posts.map((post) => {
    const d = post.data;
    return {
      id: post.id,
      url: url(post),
      title: d.title,
      description: d.description,
      category: d.category,
      categorySlug: slug(d.category),
      subcategory: d.subcategory,
      subcategorySlug: d.subcategory && slug(d.subcategory),
      tags: d.tags,
      tagSlugs: d.tags.map(slug),
      series: d.series,
      seriesTitle: d.series ? seriesTitle(d.series) : undefined,
      seriesOrder: d.seriesOrder,
      publishedAt: +d.publishedAt,
      updatedAt: +(d.updatedAt ?? d.publishedAt),
      minutes: minutes(post),
      sample: d.sample,
    };
  });
}

export function relatedPosts(
  post: Post,
  posts: Post[],
  limit = 2,
  exclude: Iterable<string> = [],
): Post[] {
  return relatedPostsWithReasons(post, posts, limit, exclude).map((match) => match.post);
}

export function relatedPostsWithReasons(
  post: Post,
  posts: Post[],
  limit = 2,
  exclude: Iterable<string> = [],
) {
  const tags = new Set(post.data.tags);
  const skip = new Set(exclude);
  return posts
    .filter(
      (other) =>
        other.id !== post.id && !other.data.draft && !skip.has(other.id),
    )
    .map((other) => {
      const sharedTags = other.data.tags.filter((tag) => tags.has(tag));
      const sameCategory = other.data.category === post.data.category;
      const score = 2 * sharedTags.length + Number(sameCategory);
      return { post: other, score, sharedTags, sameCategory };
    })
    .filter(({ score }) => score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        +b.post.data.publishedAt - +a.post.data.publishedAt,
    )
    .slice(0, limit);
}

export async function journal() {
  const { getCollection } = await import("astro:content");
  const posts = (
    await getCollection(
      "articles",
      ({ data }) => !import.meta.env.PROD || !data.draft,
    )
  ).sort(
    (a, b) =>
      +b.data.publishedAt - +a.data.publishedAt || a.id.localeCompare(b.id),
  );
  // Each invocation owns a single route namespace, including one parent's children.
  function topics(
    source: Post[],
    labels: (p: Post) => string[],
    pathFor: (name: string) => string,
  ) {
    const names = [...new Set(source.flatMap(labels))].sort();
    const paths = new Set<string>();
    return names.map((name) => {
      const path = pathFor(name);
      if (!slug(name) || paths.has(path))
        throw Error("Ambiguous topic slug for " + name + " at " + path);
      paths.add(path);
      return {
        name,
        slug: slug(name),
        path,
        posts: source.filter((p) => labels(p).includes(name)),
      };
    });
  }
  const categories = topics(posts, (p) => [p.data.category], categoryUrl).map(
    (parent) => ({
      ...parent,
      directPosts: parent.posts.filter((p) => !p.data.subcategory),
      subcategories: topics(
        parent.posts,
        (p) => (p.data.subcategory ? [p.data.subcategory] : []),
        (name) => categoryUrl(parent.name, name),
      ).map((child) => ({
        ...child,
        parentName: parent.name,
        parentSlug: parent.slug,
      })),
    }),
  );
  const tags = topics(
    posts,
    (p) => p.data.tags,
    (name) => topicUrl("tags", name),
  );
  const series = [
    ...new Set(posts.flatMap((p) => (p.data.series ? [p.data.series] : []))),
  ].map((id) => {
    const chapters = posts
      .filter((p) => p.data.series === id)
      .sort((a, b) => a.data.seriesOrder! - b.data.seriesOrder!);
    if (
      new Set(chapters.map((c) => c.data.seriesOrder)).size !== chapters.length
    )
      throw Error("Duplicate seriesOrder in " + id);
    const info = seriesInfo[id];
    return {
      id,
      path: "/series/" + id + "/",
      title: info?.title ?? seriesTitle(id),
      description: info?.description,
      totalMinutes: chapters.reduce((sum, chapter) => sum + minutes(chapter), 0),
      ...(info?.status ? { status: info.status } : {}),
      ...(info?.prerequisites?.length
        ? { prerequisites: [...info.prerequisites] }
        : {}),
      chapters,
    };
  });
  const archive = new Map<number, Map<number, Post[]>>();
  for (const post of posts) {
    const d = post.data.publishedAt,
      year = d.getUTCFullYear(),
      month = d.getUTCMonth();
    const months = archive.get(year) ?? new Map<number, Post[]>();
    months.set(month, [...(months.get(month) ?? []), post]);
    archive.set(year, months);
  }
  return {
    posts,
    categories,
    tags,
    series,
    archive,
  };
}
