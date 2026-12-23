# Sevenzane Journal

A personal journal of technology, research, ideas, and interactive learning.

## Run locally

Use Node.js 26 and pnpm 11.28.13. Install the locked dependencies and start the authoring server.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Development includes drafts. For a production preview with full-text search, run the following commands and open the URL printed by Astro.

```sh
pnpm build
pnpm preview
```

## Architecture

Astro generates static pages from one validated Markdown and MDX collection. The unified processor runs remark-math and rehype-katex. Shiki generates both code themes at build time. Fonts and KaTeX assets ship with the site.

| Path | Responsibility |
| --- | --- |
| `src/content/articles/` | Articles and series chapters |
| `src/content.config.ts` | Glob loader and Zod schema |
| `src/lib/content.ts` | Publication filter, reading time, taxonomy, archive, chapter order and series descriptions |
| `src/lib/catalog.ts` | Browser-safe catalog types, filtering, sorting and URL parameters |
| `src/lib/prefs.ts` | Reading defaults, bounds, validation and pre-paint initialization |
| `src/lib/i18n.ts` | English and Simplified Chinese interface labels and UTC date formatting |
| `src/config/site.ts` | Journal identity, About sections, projects and links |
| `src/pages/` | Routes, custom 404 and RSS endpoint |
| `src/layouts/Layout.astro` | Navigation, search dialog, theme preference and SEO |
| `src/styles/` | Color and type tokens, Tailwind v4, layout and prose |
| `src/components/ReadingSettings.astro` | Reading width, font size and line height controls |
| `src/components/ArticleExplorer.astro` | Filterable list on `/articles/` with a static fallback |
| `src/components/KnowledgeSidebar.astro` | Site-wide category and series tree, mobile drawer and shared catalog JSON |
| `src/components/CatalogSort.astro` | Bilingual sort selector shared by both explorers |
| `src/components/content/` | Reusable article visuals and React islands |
| `tests/e2e.spec.ts` | Production browser and output checks |

The search button and Cmd/Ctrl + K open a native dialog. Pagefind indexes article titles, summaries and bodies after the build. A single index uses Chinese segmentation for unspaced text alongside English terms. This trades English-specific stemming for shared bilingual results. System mode follows OS changes. Explicit light and dark choices persist across visits.

## Reading and browsing

- **Reading preferences** — Open **Aa** to choose Narrow, Medium or Wide, adjust text size from 85% to 130%, or set line height from 1.50 to 2.20. The browser saves these settings in `localStorage` under `reading-prefs` and applies them before first paint.
- **Article Explorer** — On `/articles/`, combine a keyword (`q`), a category slug (`category`) and comma-separated tag slugs (`tags`). Articles must match every selected tag. Set `sort` to `newest` (default), `oldest`, `updated` or `reading` (shortest first). The URL preserves the selection for sharing, for example `/articles/?q=momentum&category=machine-learning&tags=optimization,python&sort=oldest`. Without JavaScript, the full list appears newest first.
- **Knowledge Tree** — At 1280px and above, the sidebar docks on the left and remembers its collapsed state in `localStorage` under `sidebar-collapsed`. Smaller screens use a drawer that starts closed. Tree filters work independently of the article list. Sorting changes category results while series retain chapter order.
- **Wayfinding** — The first Tab reveals a skip link to main content. Breadcrumbs show the path to articles, topics and series. Use the # beside a section heading to copy its URL. The top edge shows reading progress, and a back-to-top button appears after scrolling. Chapter links and up to two related articles follow the text. The footer links to the main directories and RSS.
- **Accessibility** — Semantic color tokens distinguish interactive boundaries from decorative dividers. Motion tokens govern short transitions. The system reduced-motion preference disables smooth scrolling and minimizes animations.
- **Print** — Scroll through interactive figures to let them render, then use the browser’s Print or Save as PDF command. The `@media print` stylesheet uses a single black-on-white column, hides navigation and controls, and includes external prose URLs.

## Interface language

Use **中文** or **EN** in the header or search dialog. The first visit follows the browser language. A saved choice in `localStorage.locale` takes precedence. Switching preserves the URL, search results and simulator state. Articles, topic names and series names stay in their authored language. Static HTML, SEO metadata and RSS default to English. Both interfaces share one sitemap and Pagefind index.

Add paired UI labels to `src/lib/i18n.ts` and bilingual journal copy to `src/config/site.ts`. Dates and archive months use UTC. CJK glyphs come from installed system fonts.

## Write an article

Add a kebab-case file under `src/content/articles/`. Choose Markdown for prose and MDX for embedded components. A file named `cache-locality.md` maps to `/articles/cache-locality/`.

```yaml
---
title: Cache Locality in Matrix Traversal
description: Compare row and column access in a row-major array.
publishedAt: 2026-12-23
category: Computer Science
tags: [Performance]
draft: true
---
```

In development, a **Draft** badge identifies unpublished entries. Production excludes drafts and their unique categories and tags from pages, navigation, the browser catalog, RSS, sitemaps and Pagefind. Preview the draft, verify the examples, then set `draft: false` when ready to publish. Dates determine sorting. Future dates do not schedule publication. Bundled examples carry a Sample label.

Set `featured: true` to highlight a post on Home. The newest featured post gets the illustration. Additional featured posts appear in compact cards.

Use Callout, ConceptCard, ComparisonTable and ArchitectureDiagram for static explanations. MermaidDiagram, Chart and GradientDescentSimulator hydrate when visible. Callouts distinguish note, tip, warning and concept with an icon and tinted border. Diagrams and charts reserve space while loading, expose busy state and link to their captions. The simulator announces status changes politely. See [AGENTS.md](AGENTS.md) for the component API, editorial rules and verification checklist.

## Verify

```sh
pnpm exec playwright install chromium
pnpm check
pnpm build
pnpm test
```

The check runs Astro diagnostics and strict TypeScript. TypeScript stays on 6.x for compatibility with Astro Check. Tests start their own preview at 127.0.0.1 on port 4437 and exercise desktop and mobile Chromium. The bundled samples supply the interaction fixtures. Update the corresponding test selectors and About project links if retiring samples. GitHub Actions repeats these steps on pushes and pull requests.

## Static hosting

Set the build environment variable `SITE_URL` to the public origin, for example `https://sevenzane.dev` (the default). Install with the frozen lockfile, run `pnpm build`, and serve the complete `dist/` directory at the domain root. This works with static hosts such as Cloudflare Pages, Netlify or a file server. Preserve directory indexes, serve WebAssembly as `application/wasm`, and return `404.html` with HTTP 404 for missing paths. Publish the Pagefind files together with the HTML, RSS and sitemap. No application server is required.
