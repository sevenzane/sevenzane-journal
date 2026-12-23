import rss from "@astrojs/rss";
import type { APIRoute } from "astro";
import { site } from "../config/site";
import { journal, url } from "../lib/content";
export const GET: APIRoute = async (context) =>
  rss({
    title: site.name,
    description: site.description.en,
    site: context.site!,
    items: (await journal()).posts.map((p) => ({
      title: p.data.title,
      description: p.data.description,
      pubDate: p.data.publishedAt,
      link: url(p),
    })),
  });
