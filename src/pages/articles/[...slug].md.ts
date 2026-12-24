import type { APIRoute } from "astro";
import { journal, type Post } from "../../lib/content";

export async function getStaticPaths() {
  const { posts } = await journal();
  return posts.map((post) => ({ params: { slug: post.id }, props: { post } }));
}

export const GET: APIRoute<{ post: Post }> = ({ props: { post } }) =>
  new Response(`# ${post.data.title}\n\n${post.body ?? ""}`, {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
