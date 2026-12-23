import { getCollection, type CollectionEntry } from "astro:content";
export type Post = CollectionEntry<"articles">;
export const url = (post: Post) => `/articles/${post.id}/`;
export const date = (value: Date) =>
  value.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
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
const seriesInfo: Record<string, { title: string; description: string }> = {
  "neural-optimization": {
    title: "Neural Optimization",
    description:
      "From a single gradient step to a training schedule, explore how neural networks learn.",
  },
};
export const seriesTitle = (id: string) =>
  seriesInfo[id]?.title ?? id.replaceAll("-", " ");
export async function journal() {
  const posts = (
    await getCollection(
      "articles",
      ({ data }) => !import.meta.env.PROD || !data.draft,
    )
  ).sort((a, b) => +b.data.publishedAt - +a.data.publishedAt);
  function topics(kind: Kind) {
    const labels = (p: Post) =>
      kind === "tags" ? p.data.tags : [p.data.category];
    const names = [...new Set(posts.flatMap(labels))].sort();
    const paths = new Set<string>();
    return names.map((name) => {
      const path = topicUrl(kind, name);
      if (!slug(name) || paths.has(path))
        throw Error("Ambiguous topic slug for " + name);
      paths.add(path);
      return {
        name,
        path,
        posts: posts.filter((p) => labels(p).includes(name)),
      };
    });
  }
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
    return {
      id,
      title: seriesTitle(id),
      description: seriesInfo[id]?.description,
      chapters,
    };
  });
  const archive = new Map<number, Map<string, Post[]>>();
  for (const post of posts) {
    const d = post.data.publishedAt,
      year = d.getUTCFullYear(),
      month = d.toLocaleString("en", { month: "long", timeZone: "UTC" });
    const months = archive.get(year) ?? new Map<string, Post[]>();
    months.set(month, [...(months.get(month) ?? []), post]);
    archive.set(year, months);
  }
  return {
    posts,
    categories: topics("categories"),
    tags: topics("tags"),
    series,
    archive,
  };
}
