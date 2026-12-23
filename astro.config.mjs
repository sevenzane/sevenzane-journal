import { defineConfig } from "astro/config";
import { unified } from "@astrojs/markdown-remark";
import mdx from "@astrojs/mdx";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import tailwind from "@tailwindcss/vite";
import math from "remark-math";
import katex from "rehype-katex";

// Provide the same scroll boundary as ComparisonTable for Markdown tables.
function wrapTables() {
  return function walk(node) {
    node.children?.forEach((child, index) => {
      if (child.tagName === "table") {
        node.children[index] = {
          type: "element",
          tagName: "div",
          properties: { className: ["table-wrap"] },
          children: [child],
        };
      } else walk(child);
    });
  };
}

export default defineConfig({
  site: process.env.SITE_URL || "https://sevenzane.dev",
  output: "static",
  integrations: [mdx(), react(), sitemap()],
  vite: { plugins: [tailwind()] },
  markdown: {
    processor: unified({
      remarkPlugins: [math],
      rehypePlugins: [wrapTables, katex],
    }),
    shikiConfig: { themes: { light: "github-light", dark: "github-dark" } },
  },
});
