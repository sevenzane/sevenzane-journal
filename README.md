# Sevenzane Journal

A personal journal of technology, research, ideas, and interactive learning.

## Run locally

Use Node.js 26 and pnpm 11.28.13. Install the locked dependencies and start the authoring server.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Development includes drafts, `/dev/components/` and the Astro Dev Toolbar. For a production preview with full-text search and no Dev Toolbar, run the following commands and open the URL printed by Astro.

```sh
pnpm build
pnpm preview
```

## Architecture

Astro generates static pages from one validated Markdown and MDX collection. The unified processor runs remark-math and rehype-katex. Shiki generates both code themes at build time. Fonts and KaTeX assets ship with the site. One deduplicated `katex@^0.16.47` serves both the stylesheet import and `rehype-katex@7`.

| Path | Responsibility |
| --- | --- |
| `src/content/articles/` | Articles and series chapters |
| `src/content.config.ts` | Glob loader and Zod schema |
| `src/lib/content.ts` | Publication filter, reading time, taxonomy, archive, chapter order and series descriptions |
| `src/lib/catalog.ts` | Browser-safe catalog types, filtering, sorting and URL parameters |
| `src/lib/prefs.ts` | Per-scope width and typography defaults, bounds, validation and `sz:user-prefs:v1` pre-paint initialization |
| `src/lib/i18n.ts` | English and Simplified Chinese interface labels and UTC date formatting |
| `src/lib/dropdown.ts` | Shared popover dropdown behaviour, selection sync and positioning |
| `src/lib/sidebar.ts` | Sidebar resize handle, bounds, keyboard steps and persistence |
| `src/lib/layout-resize.ts` | Shared edge resize handles on every scope: drag, keyboard steps, reset, ARIA semantics and reader TOC reservation |
| `src/lib/reader-resize.ts` | Thin reader adapter over `layout-resize.ts` for article edge handles |
| `src/lib/discovery.ts` | Topic and heading matching, suggestions and command palette destinations |
| `src/lib/search.ts` | Command search: Pagefind in production, catalog filtering in development |
| `src/config/site.ts` | Journal identity, About sections, projects and links |
| `src/pages/` | Routes, custom 404 and RSS endpoint |
| `src/layouts/Layout.astro` | Navigation, command search dialog, theme preference and SEO |
| `src/styles/` | Color and type tokens, Tailwind v4, layout and prose |
| `src/components/Language.astro` | Current Language dropdown (`EN` / `中文` trigger) shared by the masthead and search dialog |
| `src/components/ReadingSettings.astro` | Context-aware **Aa** panel: reader Reading settings vs section Display settings |
| `src/components/ArticleExplorer.astro`, `src/lib/explorer-controller.ts` | Filterable list shared by `/articles/` and category, subcategory and tag overviews |
| `src/components/KnowledgeSidebar.astro`, `src/lib/tree-controller.ts` | Site-wide category and series tree, rich search, mobile drawer and shared catalog JSON |
| `src/components/TreeBranch.astro` | Recursive category, subcategory and series branch with a split twisty and link |
| `src/components/TopicIllustration.astro` | Featured illustration: authored cover first, otherwise a topic-matched wireframe |
| `src/components/Surface.astro` | Signature 3D loss-surface mesh reused by the illustration system |
| `src/components/SelectMenu.astro` | Accessible top-layer popover dropdown used by every selector |
| `src/components/CatalogSort.astro` | Bilingual sort selector shared by both explorers |
| `src/components/content/` | Reusable article visuals, KnowledgeCheck and React islands |
| `src/dev/ComponentShowcase.astro` | Development-only Authoring Studio at `/dev/components/` |
| `scripts/new-article.mjs` | Draft generator and live taxonomy lookup |
| `scripts/validate-content.mjs` | Production content, publication parity, draft and search validator |
| `docs/article-template.mdx` | Draft-first copy-ready article template (outside the collection) |
| `docs/components.md` | Live component interfaces, references and showcase guide |
| `tests/e2e.spec.ts` | Production browser and output checks |
| `tests/authoring.spec.ts` | Showcase, KnowledgeCheck and production isolation checks |
| `tests/content-validation.spec.ts` | Live and isolated-fixture content validator tests |
| `tests/accessibility.spec.ts` | Strict zero-violation WCAG A/AA axe matrix, label contracts and ARIA state checks |
| `tests/production-smoke.spec.ts` | Production Dev Toolbar absence, draft/showcase 404s, assets, Markdown exports, Pagefind and dev toolbar checks |

The search button and **Cmd/Ctrl + K** open the command palette. With **All** selected, an empty search shows headings on the current article, up to six **Recently Viewed** articles and **Quick Links** to Articles, Topics, Series and Archive. Type to search articles, topics, series and current headings together. **Bookmarks** lists saved articles and searches their metadata locally, even when Pagefind is unavailable. Both scopes resolve local IDs against the flat `#articles-catalog` array. The separate persisted `#discovery-catalog` contains taxonomy destinations and counts from the same journal collection. The palette and article filters share suggested searches when a query has no matches.

In production, **All** queries the Pagefind index of article titles, summaries and bodies. The build indexes the authored English documents with English tokenization and stemming, while the interface switches languages at runtime without reindexing. Because Pagefind also returns short reverse-prefix matches such as `a` for `art` or `article`, the palette keeps a hit only when a marked term plausibly matches a query token, preserving exact matches, forward prefixes, legitimate stems, plurals and title-only hits; explicitly quoted phrases follow Pagefind's exact query. Excerpt marks are parsed as text with outer whitespace and punctuation trimmed from the highlighted range while preserving all visible punctuation, and excerpt content is never assigned as HTML. If Pagefind fails, the palette reports that search is unavailable with zero options and never falls back to the catalog. Development searches the shared catalog JSON with `filterCatalog`. Arrow keys, Home and End move the active hit, Enter opens it and Escape closes the palette and returns focus to the trigger. Each article hit shows its category, optional subcategory and reading time. The plain-text excerpt omits the repeated title and centers on the first match. CSS highlight ranges emphasize matches without adding elements to the excerpt, and closing the palette or swapping pages cancels pending requests and clears those highlights. System mode follows OS changes. Explicit light and dark choices persist across visits.

## Reading and browsing

- **Workspace shell** — The masthead is sticky at `--mast-h` and the docked knowledge tree scrolls on its own, so wheel input over the rail never moves the page. Astro's `<ClientRouter />` swaps only the page column; the masthead, sidebar, drawer, search dialog and catalog JSON carry `transition:persist`, and every interactive module binds on `astro:page-load` and `astro:after-swap` while releasing listeners on `astro:before-swap`. Live preferences (theme, locale, width, sidebar state) are copied to the incoming document root so no navigation flashes.
- **Page layouts** — `Layout.astro` takes `layout="home" | "reader" | "collection"` and `scope` (`home`, `articles`, `topics`, `series`, `archive`, `about` or `reader`, exposed as `data-layout-scope` on `<html>` and `main.wrap`). Home uses a wide discovery measure, the reader follows the reading measure, and collections stay scannable. The header spans the workspace independently of the content width, so changing width never moves the navigation links.
- **Reading preferences** — Widths persist per layout scope in `sz:user-prefs:v1` alongside global `fontScale` (85–130%) and `leading` (1.50–2.20); a legacy `reading-prefs` object migrates into the reader scope once and is removed only after the migrated value is saved to `sz:user-prefs:v1`. Each scope has its own min/max/step and Narrow/Medium/Wide presets (applied through `--wrap-max`, `--page-measure` and `--reader-measure`), while **Full** stores the scope maximum as its preferred ceiling and fills whatever space is available. From Full, an inward step trades Full for a custom measure whereas an outward step or drag stays Full. The **Aa** panel is context-aware: articles open **Reading settings** (width, line height, live preview, Focus Mode) and other scopes open **Display settings** with the line-height row, preview and Focus Mode hidden. Its dual resets restore either the current scope's width only or all preferences. Drag either edge handle (or focus it and use arrows, Home, End, or double-click to reset) to drive the same scope measure; `src/lib/layout-resize.ts` handles every scope and `src/lib/reader-resize.ts` adapts the reader, keeping handles, presets and slider in sync via `readingprefschange`. Handles render above 930px and stay out of print.
- **Local reading tools** — Save articles and filter them with `/articles/?bookmarked=1`. The browser stores up to 200 saved IDs in `sz:bookmarks:v1`, six recent IDs in `sz:recent:v1` and 50 reading positions in `sz:reading-positions:v1`. Resume uses the current layout and yields to explicit heading links. If storage fails, changes last only in the current tab.
- **Article actions** — Copy Markdown retrieves `/articles/<slug>.md`, the title followed by the authored Markdown or MDX body without YAML frontmatter. MDX exports include imports, JSX and source comments. Check these for private material before publishing. Production exports exclude drafts. Cite provides plain text and BibTeX. If clipboard access fails, copy the selected text manually.
- **Focus Mode** — Toggle **Aa → Focus Mode** or press **Alt+Shift+F** to hide the docked tree and side contents while keeping the masthead visible. Toggle again to restore your sidebar preference, or use the tree button to leave Focus Mode and open the tree. Focus Mode persists separately under `sz:focus:v1` and survives **Reset defaults**.
- **Dropdowns** — Sorting and theme controls use `SelectMenu.astro`. The React simulator shares their top-layer popover behavior through `src/lib/dropdown.ts`. It escapes the scrolling sidebar, aligns to its trigger, flips above a low trigger, supports arrow, Home, End, type-ahead and Escape keys, and returns focus to the trigger. Controls without popover support are disabled instead of failing.
- **Article Explorer** — On `/articles/`, combine a keyword (`q`), a category slug (`category`), a subcategory slug (`subcategory`) and comma-separated tag slugs (`tags`). Articles must match every selected tag. Set `sort` to `newest` (default), `oldest`, `updated` or `reading` (shortest first). The URL preserves the selection for sharing, for example `/articles/?q=momentum&category=machine-learning&tags=optimization,python&sort=oldest`. The same component serves `/topics/categories/<category>/`, `/topics/categories/<category>/<subcategory>/` and tag overviews with the scope locked in the route. Without JavaScript, the full list appears newest first.
- **Knowledge Tree** — At 1280px and above, the sidebar docks on the left, animates open and closed, and remembers its collapsed state in `localStorage` under `sidebar-collapsed`. Drag the right edge, or focus the handle and use the arrow keys, to resize between 220px and 420px. The width persists under `sidebar-width`. A narrow column or a wide sidebar moves the article contents into the inline disclosure. Smaller screens use a drawer that starts closed. Tree filters work independently of the article list, and a query also lists the matching categories, subcategories, series and tags above the tree with filtered article counts and a polite summary. Category, subcategory and series links open their overviews. Tag buttons toggle the tree filter. Sorting preserves chapter order.
- **Wayfinding** — The first Tab reveals a skip link to main content. Breadcrumbs show the path to articles, topics and series. Use the # beside a section heading to copy its URL. The top edge shows reading progress, and a back-to-top button appears after scrolling. Both the sticky contents and the inline disclosure mark the active heading with `aria-current="location"`. Chapter links and up to two related articles follow the text; the related section is omitted when nothing matches. The footer links to the main directories and RSS.
- **Accessibility** — Semantic token tiers separate surfaces (`--surface-sidebar`, `--surface-subtle`, `--surface-hover`, `--surface-selected`), resting whisper borders (`--border-subtle`) and interactive boundaries (`--border-control`) from decorative dividers (`--line`), with matching radius tiers for controls, cards and dialogs. Motion tokens govern short transitions. The system reduced-motion preference disables smooth scrolling and minimizes animations.
- **Print** — Scroll through interactive figures to let them render, then use the browser’s Print or Save as PDF command. The `@media print` stylesheet uses a single black-on-white column, hides navigation and controls, and includes external prose URLs.

## Interface language

Use the **Current Language** dropdown — the trigger showing **EN** or **中文** in the header or inside the search dialog, with an **Interface language** listbox offering English and 简体中文 — to switch the interface. The first visit follows the browser language. A saved choice in `localStorage.locale` takes precedence. Switching preserves the URL, search results and simulator state. Articles, topic names and series names stay in their authored language. Static HTML, SEO metadata and RSS default to English. Both interfaces share one sitemap and Pagefind index.

Add paired UI labels to `src/lib/i18n.ts` and bilingual journal copy to `src/config/site.ts`. Dates and archive months use UTC. CJK glyphs come from installed system fonts.

## Write an article

Run `pnpm new:article` in a terminal for prompts, or supply the slug, title and category directly. Preview the file with `--dry-run`, then omit that flag to create it.

```sh
pnpm new:article --list-taxonomy
pnpm new:article --slug cache-locality --format md --title "Cache Locality in Matrix Traversal" --category "Computer Science" --subcategory Performance --tags Performance --dry-run
```

The generator creates a private draft under `src/content/articles/` and refuses to overwrite an existing article. It defaults to MDX, English and today's UTC date. Nested kebab-case paths adjust MDX imports automatically. The last segment cannot be `index`. Use `--list-taxonomy --json` for existing spellings and next chapter numbers, and `--help` for all flags.

A file named `cache-locality.md` maps to `/articles/cache-locality/`. Its frontmatter might look like this.

```yaml
---
title: Cache Locality in Matrix Traversal
description: Compare row and column access in a row-major array.
publishedAt: 2026-12-23
category: Computer Science
subcategory: Performance
tags: [Performance]
draft: true
---
```

Optional `lang` sets the authored BCP 47 language tag (default `"en"`, e.g. `"zh-CN"`). It applies to the article H1, summary, cover caption, `.prose` body, breadcrumb current segment and neighbor/related titles, while `<html lang>` continues to reflect the interface locale.

Add an optional `references` list in frontmatter. Each entry needs nonempty `text` and may include an HTTP or HTTPS `url`. References appear after the body and links print with their URLs.

`subcategory` is optional. When present, the article also appears on `/topics/categories/<category>/<subcategory>/`, and the category overview links to that nested page. Omit it for a single-level category.

In development, a **Draft** badge identifies unpublished entries. Production excludes drafts and their unique categories and tags from pages, navigation, the browser catalog, RSS, sitemaps and Pagefind. Preview the draft, verify the examples, then set `draft: false` when ready to publish. Dates determine sorting. Future dates do not schedule publication. Bundled examples carry a Sample label.

Set `featured: true` to highlight a post on Home. The newest featured post gets the only illustrated card, and additional featured posts appear as quiet companion cards. `TopicIllustration.astro` shows an authored `cover` when one exists; otherwise it picks a wireframe from the post's category, subcategory and tags — an agent hub and tool-contract network, a token generation and KV verification pipeline, or the signature loss surface — and records the choice in `data-illustration`. Every wireframe uses `currentColor` and CSS variables, so it adapts to both themes. Home's Topics column reads `categoryMeta()` from `src/lib/content.ts` for a stable icon and an optional one-line bilingual description, so reordering categories never changes their icons.

Use Callout, ConceptCard, ComparisonTable and ArchitectureDiagram for static explanations. MermaidDiagram, Chart and GradientDescentSimulator hydrate when visible. Callouts distinguish note, tip, warning and concept with an icon and tinted border. Diagrams and charts reserve space while loading, expose busy state and link to their captions. Chart accepts optional `seriesName`, `xPrefix`, `unit`, `format` (`raw`, `percent` or `fixed`) and `decimals` so its tooltip and accessible label name the quantity and unit; the plotted values stay as authored. The simulator announces status changes politely.

### KnowledgeCheck and component reference

**KnowledgeCheck** (`src/components/content/KnowledgeCheck.astro`) adds a self-check question without a React island. Props: `question`, `options` (`{ text: string; correct?: boolean }[]`, 2–6 entries with exactly one `correct: true`), `explanation`, and optional `id`, `hint` and `lang` (default `"en"`). Render-time validation throws on invalid option counts, missing or multiple correct answers, empty text or malformed `id`. It renders a native `<fieldset>`/`<legend>` radio group (`name="kc-" + id`), optional hint and explanation in native `<details>` disclosures (explanation readable with JavaScript disabled), a **Check answer** button and a localized `aria-live="polite"` status (`unanswered`, `incorrect`, `correct`). Interface labels switch with `pair(en, zh)` strings while authored content keeps its `lang` and selected radio across `localechange`. The root carries `data-pagefind-ignore`, and print shows question, options and explanation while hiding the submit button and feedback controls.

For a manual start, copy [docs/article-template.mdx](docs/article-template.mdx) (outside `src/content/`, with `draft: true`, optional `references`, component imports and heading rules). See [docs/components.md](docs/components.md) for all eight content components plus `References`, citations, illustration contracts and prop tables, and [AGENTS.md](AGENTS.md) for editorial rules.

Run `pnpm dev` and open **Authoring Studio** in the footer at **`/dev/components/`** to preview local drafts, copy snippets and review the publishing checklist. The showcase (`src/dev/ComponentShowcase.astro`) lives outside `src/pages/` and is registered by `astro.config.mjs` only when `command === "dev"`. It renders `noindex` and `data-pagefind-ignore`, never receives a production route (`/dev/components` and `/dev/components/` return 404 on `pnpm preview`), and sample articles never get injected quiz examples.

### Content validation

Run `pnpm check:content` after `pnpm build`. `scripts/validate-content.mjs` checks frontmatter (including HTTP/HTTPS-only reference URLs), case-folded IDs, taxonomy slugs, per-parent subcategory slugs, duplicate tags and `seriesOrder`, body/HTML heading rules, internal links, `#hash` targets and local assets, publication parity across HTML, `.md` exports (without frontmatter, starting with `# <title>`), `#articles-catalog`, `#discovery-catalog`, RSS and sitemaps, draft isolation (including gzip-decoded Pagefind fragments), the single-English Pagefind index (`page_count` and fragment URLs) and showcase isolation. Pass `--content <dir> --dist <dir> --public <dir>` to test isolated fixture directories without touching repository files.

## Verify

```sh
pnpm exec playwright install chromium
pnpm verify:publish
pnpm test
```

`pnpm verify:publish` runs `pnpm check` (Astro diagnostics and strict TypeScript), `pnpm build` and `pnpm check:content` in order. Builds refuse `NODE_ENV=development` to protect drafts. Content validation runs against the fresh production `dist/` build and fails with file-and-reason diagnostics on any error. Tests start their own development server at `127.0.0.1:4438` and production preview at `127.0.0.1:4437` and exercise desktop and mobile Chromium. `tests/authoring.spec.ts` covers `/dev/components/`, KnowledgeCheck interaction/localization/print/no-JS contracts and production showcase 404s; `tests/content-validation.spec.ts` checks the live build plus isolated negative fixtures in temporary directories; `tests/accessibility.spec.ts` runs strict WCAG A/AA axe scans across locales, themes, routes and interactive states (zero violations); `tests/production-smoke.spec.ts` verifies that production serves zero Dev Toolbar, 404s drafts and `/dev/components`, leaks no draft/showcase content, serves static assets and `.md` exports with HTTP 200, answers Pagefind body searches without draft terms, and still enables the Dev Toolbar on the dev server. The bundled samples supply the remaining interaction fixtures. Update the corresponding test selectors and About project links if retiring samples. GitHub Actions runs `pnpm check`, `pnpm build`, `pnpm check:content`, Playwright installation and `pnpm test` on pushes and pull requests.

## Static hosting

Set the build environment variable `SITE_URL` to the public origin, for example `https://sevenzane.dev` (the default). Install with the frozen lockfile, run `pnpm build`, and serve the complete `dist/` directory at the domain root. This works with static hosts such as Cloudflare Pages, Netlify or a file server. Preserve directory indexes, serve WebAssembly as `application/wasm`, and return `404.html` with HTTP 404 for missing paths. Publish the Pagefind files together with the HTML, RSS and sitemap. No application server is required.
