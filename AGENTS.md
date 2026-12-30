# Sevenzane Journal authoring guide

## Scope and workflow

Read the article and related chapters before editing. Check Git status, preserve unrelated work and keep changes scoped to the request. Provide English and Simplified Chinese for navigation and interface copy. Preserve the intended article language. Avoid invented personal details, placeholder claims and editorial process notes in public pages.

1. Check `pnpm new:article --list-taxonomy`, then use `pnpm new:article --slug <path> --title "<title>" --category "<label>"` for a draft in `src/content/articles/`. Use `--format md` for plain Markdown or `--dry-run` to preview. Nested paths become part of the URL. Avoid terminal `index` and keep published paths stable.
2. Start with the frontmatter example in [README.md](README.md) and keep drafts private. Development serves drafts, so keep the development server local.
3. Preview local drafts and component snippets in **Authoring Studio** at `/dev/components/` using `pnpm dev`. Check statements, examples, citations, figures and headings in reading order. Confirm permission to publish before clearing a draft flag.
4. Run the production checks below. Leave version control and deployment to the task's explicit authorization.

## Interface localization

- Add each UI key with `pair(en, zh)` in `src/lib/i18n.ts`. Render static labels with `<Ui text="latest" />`, use `aria("menu")` for control labels and pass a dictionary pair to Layout for translated page titles. Store journal descriptions and About copy as pairs in `src/config/site.ts`. Keep feed and SEO values plain English strings.
- Keep routes independent of labels. Mark authored English headings and prose with `lang="en"` and keep article content, taxonomy names and authored component copy unchanged. Exclude interface controls from Pagefind.
- Use `translate` with the current locale and stable state keys. Listen for `localechange` in dynamic Astro scripts and use `useLocale()` in React islands. Keep Pagefind counts aligned with published articles when adding content.

## Metadata and publication

The schema lives in `src/content.config.ts`. Use nonempty `title`, `description` and `category`, plus an ISO `publishedAt` date. Quote YAML strings containing colons or other special characters. Use `updatedAt` for substantive revisions. Choose established category and tag spellings from the Topics page. Distinct names must produce distinct slugs within each taxonomy.

- `tags` defaults to an empty array. Use string labels.
- `subcategory` is optional. It nests under `category` and adds `/topics/categories/<category>/<subcategory>/`. Slugs must stay unique among the subcategories of one parent. Optional `lang` is a BCP 47 tag (default `"en"`, e.g. `"zh-CN"`) applied to the article H1, summary, cover, `.prose` body and breadcrumb/neighbor titles while `<html lang>` tracks the interface locale.
- `series` is a lowercase kebab-case ID. Pair it with a unique positive integer `seriesOrder`. Set both or neither. Optional series title and summary belong in the series metadata in `src/lib/content.ts`.
- `draft`, `featured` and `sample` default to false. Home gives the newest featured article the only illustrated card. Use compact secondary cards for all other featured posts. Reserve `sample: true` for demonstration content. Keep the speculative decoding fixture in draft status.
- An optional `cover` needs a `src` URL and descriptive `alt`. Add a `caption` when context or attribution helps. Use root-relative paths for files under `public/`. Public assets ship even when a referring article is a draft. Keep confidential assets outside the project.
- Render the featured illustration with `TopicIllustration.astro` and let it resolve the variant. An authored `cover` always wins; otherwise the post's category, subcategory and tag slugs pick the agent network, the token and KV pipeline, or the loss surface, and the wrapper records it in `data-illustration`. Keep the wireframes decorative (`aria-hidden`), drawn with `currentColor` and CSS variables only, and keep `Surface.astro` reusable for the loss mesh. Add a variant by extending the key lists there rather than by special-casing a post.
- Keep category discovery metadata in `categoryMeta()` in `src/lib/content.ts`. Icons stay keyed by category slug so reordering never changes them, unknown categories fall back to `folder`, and an unknown category omits its description instead of inventing one.

All publication surfaces must use `journal()` from `src/lib/content.ts`. Derive slugs, reading time, archive groups, chapter counts and neighbors there. Never hardcode chapter links into the series model. Development may show drafts with a **Draft** badge in metadata, archives and chapter lists. Production must exclude draft content and draft-only taxonomy from navigation, filters and all publication outputs.

## Catalog and reading preferences

- Pass the posts returned by `journal()` to `catalogOf(posts)` in `src/lib/content.ts`. The explorers and command palette share the same `#articles-catalog` JSON. Keep the browser payload free of publication flags such as `draft`. Preserve the `sample` marker.
- Keep `src/lib/catalog.ts` independent of Astro. Reuse its filtering, sorting and URL helpers and the shared `CatalogSort.astro` selector. Match all selected tags, keep tree filters independent of the directory URL and preserve series chapter order.
- Keep the persisted rail in `src/lib/tree-controller.ts` and delegate workspace transitions to the document. In `src/lib/explorer-controller.ts`, release page listeners and animation frames before swaps and restore history only for the mounted pathname.
- Reuse `ArticleExplorer.astro` for `/articles/` and for category, subcategory and tag overviews. Lock the route scope through its props and keep scoped fields out of the shared URL.
- Keep the keyword search and sort visible at every width. Up to 700px the secondary facets collapse into `details.facet-disclosure`, which opens by itself while a facet is active and keeps removable chips beside it. Skip any category or subcategory facet whose single option already covers every scoped post, since the overview already links that destination.
- Use `SelectMenu.astro` and `src/lib/dropdown.ts` for every selector instead of a native `<select>`. Keep the popover in the top layer, restore focus to the trigger on close, and let the module disable the control when the Popover API is missing.
- Use `src/lib/sidebar.ts` for the animated sidebar and its drag handle (220–420px). Let the article container width determine whether the TOC is sticky or inline. Keep the width within `--sidebar-min` and `--sidebar-max` in `src/styles/tokens.css`, persist it under `sidebar-width` and apply it before first paint.
- Use `src/lib/search.ts` for the command palette. Production searches article bodies through Pagefind only, even on failure. Development uses `filterCatalog` on the catalog JSON. Keep keyboard navigation and localized hints in sync. Keep result metadata in the catalog. Drop the repeated title from each excerpt, center the window on the first match, and paint matches with CSS highlight ranges over a single text node. Never assign excerpt content as HTML.
- Use `src/lib/prefs.ts` for reading defaults, limits, validation and pre-paint application. Widths persist per scope in `sz:user-prefs:v1` across seven layouts (home, articles, topics, series, archive, about, reader), each with its own min/max/step and Narrow/Medium/Wide presets. **Full** stores the scope maximum as the preferred ceiling and renders into whatever space is available, so an inward step trades Full for a custom measure while an outward drag keeps it. Migrate a legacy `reading-prefs` object into the reader scope once, persist it to `sz:user-prefs:v1` and remove the legacy key only after a confirmed write. Define width modes through `--wrap-max`, `--page-measure` and `--reader-measure` in `src/styles/tokens.css`. Apply `--font-scale` and `--reading-leading` to reading content while keeping navigation and controls stable.
- Use `src/lib/layout-resize.ts` for the shared edge resize controller on every scope: drag, keyboard steps (arrows, Home, End), double-click reset, ARIA separator semantics and the reader TOC reservation all live there. `src/lib/reader-resize.ts` is the thin reader adapter; both edges drive the scope's single measure, and the preset buttons, the measure slider and the handles stay in sync through `readingprefschange`.
- Keep the **Aa** panel context-aware: article pages open **Reading settings** (width, line height, live preview, Focus Mode) while every other scope opens **Display settings** with the line-height row, preview and Focus Mode hidden. The dual resets restore the current scope's width only (`resetReaderWidthHint`/`resetSectionWidthHint` wording) or every preference (`resetAllDefaults`).
- Keep one `katex@^0.16.47` installation for both the stylesheet import and `rehype-katex@7.x`.

## Reading and navigation

- Give genuinely wide blocks a zero-JS continuation cue: `.table-wrap`, `.prose .katex-display` and `.prose pre` layer two `local` covers over two `scroll` edge fades and clear them in `@media print`. Keep code, tables and display math inside the compact column, and stack multi-part equations with `\begin{aligned}`.
- Keep interactive boundaries on `--border-control` and decorative dividers on `--line`. Use semantic surface and shadow tokens in both themes. Use `--dur-fast`, `--dur-base` and `--ease-out` for targeted transitions. Preserve the reduced-motion overrides and automatic scrolling.
- Keep the surface tiers meaningful: `--surface-sidebar` for the rail, `--surface-subtle` for resting controls and cards, `--surface-hover` for interaction and `--surface-selected` for the active row, with `--border-subtle` for resting boundaries and `--border-control` once a boundary has to read as an edge. Reach for `--radius-control`, `--radius-card` and `--radius-dialog` instead of raw values, and keep both themes and the print overrides in step.
- Keep the sticky shell intact: the masthead pins at `--mast-h`, the docked rail scrolls independently, and `transition:persist` keeps the masthead, sidebar, drawer, search dialog and catalog JSON across `<ClientRouter />` swaps. Bind page modules on `astro:page-load` and `astro:after-swap`, release them on `astro:before-swap`, and never let the header depend on the reading width.
- Set `layout="home" | "reader" | "collection"` on `Layout.astro` for a new page instead of overriding the measure. Home discovers, the reader follows the reading measure, and collections stay scannable.
- Keep the skip link first in the tab order. Breadcrumbs end with the non-link current page. Preserve stable H2/H3 IDs for the TOC and heading copy buttons. Mark the active heading with `aria-current="location"` in both the sticky contents and the inline disclosure, and coalesce scroll-spy work into one animation frame. Exclude these controls, article progress, back-to-top, footer and related reading from Pagefind.
- Keep the compact navigation disclosure in `src/lib/navmenu.ts`. `#menu` precedes `#nav` in the DOM so the keyboard order is trigger, links, content, and Escape, outside clicks, focus leaving the group and crossing the 930px breakpoint all collapse it. Every other control that dismisses the panel calls `setNavOpen`.
- Float `#back-to-top` only while it sits in free margin beside the page column at 1280px and wider; everywhere else the in-flow footer copy carries the control so it never covers prose, code bars or other controls.
- Keep the article header free of repeats: the breadcrumb owns the category path on the detail page (`<Meta showTaxonomy={false} />`) and the series link appears once, with its part number. List cards keep the taxonomy in `Meta`.
- Use `relatedPosts()` with the journal collection. Rank by shared tags and category, then publication date. Keep the existing chapter links and omit the related section when nothing matches. Pass the previous and next chapter ids as the exclusion list so chapter navigation and continue reading never repeat an article.
- Search articles and taxonomy together. Link category, subcategory and series matches to overviews and let tag buttons toggle the shared tree filters. Show filtered article counts in `.tree-matches` with a polite `#tree-summary`, and keep the rail free of horizontal overflow.
- Mark the branch rows that contain the current page with `data-ancestor="true"` and tint their guide line. In the drawer, wrap `.tree-tags` and reveal the rest with a `+N more` toggle; a selected tag always stays visible.
- Check `@media print` in both themes. Keep the article single-column, hide controls, expose external prose URLs and avoid splitting figures, code or tables. Let visible islands render before checking PDF output.

## Write and illustrate

The layout supplies the H1. Use H2 for sections and H3 for subsections. Keep heading text descriptive and unique. Use language-tagged fenced code, readable tables, meaningful image alternatives, inline dollar math and double-dollar display equations. Define symbols and units. Check numerical results independently, state assumptions and label illustrative data. Cite primary sources for empirical or version-sensitive claims.

Prefer Markdown for prose. MDX is executable project code, so review imports and expressions. Import components from `../../components/content/` in a top-level MDX article. Adjust the relative path for nested files. Use the `.astro` suffix for static imports and omit the extension for React imports.

| Component | Usage |
| --- | --- |
| Callout | Wrap a short aside. Choose note (slate), tip (sage), warning (terracotta) or concept (violet). Preserve the distinct icons and optional authored title. |
| ConceptCard | Supply term, intuition and takeaway strings. Put the formal definition or equation inside the slot. |
| ComparisonTable | Provide caption, headers and rows. Each string array in rows should match the header length. |
| ArchitectureDiagram | Pass an ordered modules array of short labels and a caption for a linear pipeline. |
| MermaidDiagram | Pass a trusted Mermaid source string and caption for branching or cyclic flows. Add `responsive` to a `flowchart TD` to switch to left-to-right layout in wide columns. |
| Chart | Pass equally sized labels and numeric values arrays. Include axes, units and provenance in the caption or adjacent prose. Add `seriesName`, `xPrefix`, `unit`, `format` (`raw`, `percent`, `fixed`) and `decimals` so the tooltip and accessible label state the quantity and unit; the plotted values stay untouched. |
| GradientDescentSimulator | Embed without props. Explain the initial conditions and give a prediction readers can test. |
| KnowledgeCheck | Pass `question`, `options` (`{ text, correct? }[]`, 2–6 items with exactly one `correct: true`), `explanation`, and optional `id`, `hint` and `lang` (`"en"` default). |

Full prop tables, accessibility contracts and `References`/citation details live in [docs/components.md](docs/components.md). A draft-first copy-ready template lives at [docs/article-template.mdx](docs/article-template.mdx) (outside `src/content/`); copy it into `src/content/articles/<slug>.mdx`, adjust relative imports for nesting and keep `draft: true` while authoring.

```mdx
import Callout from '../../components/content/Callout.astro'
import Chart from '../../components/content/Chart'
import KnowledgeCheck from '../../components/content/KnowledgeCheck.astro'

<Callout type="tip" title="Read the axes">

Each doubling of the token count doubles dense cache memory.

</Callout>

<Chart client:visible labels={["0", "1024", "2048"]} values={[0, 128, 256]} caption="Cache memory in MiB by token count at 128 KiB per token." />

<KnowledgeCheck
  id="kv-doubling-check"
  question="What happens to dense KV cache bytes when sequence length doubles?"
  options={[
    { text: "They stay constant" },
    { text: "They double", correct: true },
    { text: "They grow with the square of sequence length" },
  ]}
  hint="Count stored K/V vectors per token, not attention score entries."
  explanation="The cache stores one K and one V vector per token per layer, so bytes grow linearly with sequence length."
/>
```

Keep diagram and chart loading labels localized and outside Pagefind. Reserve space, expose `aria-busy` and connect each graphic to its authored caption with `aria-describedby`. Preserve the simulator’s polite live status.

### Mathematical typesetting

- Use structured LaTeX in both inline (`$...$`) and display (`$$...$$`) math. Write fractions, ratios, derivatives and normalizations with `\frac{...}{...}`, including `\frac{df}{dx}` and `\frac{\partial f}{\partial x}`. Never flatten them into `x^2/2`, `(x^2-1)^2/4`, `1/(1+e^{-x})`, `df/dx` or `\|\Delta\theta_t\|/(\|\theta_t\|+\epsilon)`. Use `\sqrt{...}`, `\sum_{i=1}^{n}`, `\mathbb{E}_{X}[\cdot]` and `\begin{cases}...\end{cases}`. Size delimiters with `\left...\right` or `\bigl...\bigr`.
- Reserve slashes in math for conventions such as units in `\text{MiB/s}` or `\text{tokens/s}` and algebraic quotients like `G/H` or `\mathbb{R}/\mathbb{Z}`. Use a fraction for arithmetic division, especially with operators, norms, parentheses, powers or sums. Ordinary prose can use slashes.
- Choose placement for meaning and reading flow. Keep symbols such as `$\theta_t$`, short relations like `$\eta < \frac{2}{L}$` and functions like `$f(x)=\frac{(x^2-1)^2}{4}$` inline. Even a compound ratio like `$\frac{\|\Delta\theta_t\|}{\|\theta_t\|+\epsilon}$` can sit naturally in a sentence. Use display math to emphasize a definition, an update rule or a standalone formula, to give limits room, or to stack a derivation with `\begin{aligned}`.
- `KnowledgeCheck` (`question`, `options[].text`, `hint`, `explanation`) and `ComparisonTable` (`headers`, `rows`, `caption`) accept inline `$...$`. Use real math in place of `x² / 2` or `xₜ₊₁`. The server helper `src/lib/inline-math.ts` uses the shared KaTeX installation at build time, escapes all plain text and needs no client JavaScript for math. See [component examples](docs/components.md#3-comparisontable) for escaping.

### KnowledgeCheck and component showcase rules

- KnowledgeCheck validates props during rendering and throws a descriptive `Error` when options are fewer than 2 or more than 6, correct options do not number exactly 1, `id` is malformed or question/option/hint/explanation text is empty. Use a stable explicit `id` so radio groups (`name="kc-" + id`) stay unique and deterministic.
- Hint and explanation use native `<details>` disclosures so explanation is readable without JavaScript. The **Check answer** button reports `unanswered` / `incorrect` / `correct` in a localized `aria-live="polite"` status via `pair(en, zh)` keys (`ui.kcCheck`, `ui.kcUnanswered`, `ui.kcIncorrect`, `ui.kcCorrect`, etc.). Authored question, options, hint and explanation keep `lang` (default `"en"`) across `localechange`, and selected radios survive locale changes.
- KnowledgeCheck roots carry `data-pagefind-ignore`. Never insert KnowledgeCheck examples into published articles under `src/content/articles/` just to demonstrate the component. `@media print` in `src/styles/prose.css` prints question, options and the expanded explanation while hiding the submit button and live feedback.
- Preview all eight components and sample References at **`/dev/components/`** on the local dev server (`pnpm dev`). `src/dev/ComponentShowcase.astro` sits outside `src/pages/` and is injected only when `astro.config.mjs` sees `command === "dev"`. It uses `Layout` with `noindex` (`<meta name="robots" content="noindex, nofollow">`) and `data-pagefind-ignore`. Production builds never emit it; both `/dev/components` and `/dev/components/` must return 404 on `pnpm preview`.

Reuse these components whenever their data model fits. Add a component only for a distinct recurring need. Keep static markup in Astro. Use React with `client:visible` for the three interactive React components. Keep critical explanations readable before hydration. Use `src/styles/tokens.css` for theme values and `prose.css` for article styling. Avoid external runtime assets.

## Verification and extensions

Run `pnpm install --frozen-lockfile` and `pnpm exec playwright install chromium` on a fresh checkout. Run `pnpm verify:publish` (check, build, content validation), then `pnpm test`. Builds fail closed with `NODE_ENV=development`. CI runs `pnpm check:content` between `pnpm build` and Playwright browser installation. Check catalog search locally and verify the new title and a body phrase in the production preview. For drafts, verify absence from generated HTML, catalog JSON, discovery JSON, RSS, sitemaps, Markdown exports and search results.

### Content validation (`pnpm check:content`)

`scripts/validate-content.mjs` parses YAML frontmatter with the `yaml` package (`parse`) and uses a deterministic HTML scanner (never regex parsing of nested HTML) plus `node:zlib` gunzip for Pagefind fragments. It requires a fresh `pnpm build` and exits 1 with actionable `file: reason` diagnostics on any failure across nine groups:

1. Frontmatter fields, dates, references (HTTP/HTTPS URLs only), covers, post IDs and paired `series`/`seriesOrder`.
2. Uniqueness: case-folded post IDs, category/tag slugs, subcategory slugs per parent category, duplicate tags per post and duplicate `seriesOrder` per series.
3. Headings: no body H1 outside code fences, no skipped heading levels (source or generated HTML), single H1 and nonempty unique headings in generated HTML.
4. Links and assets: internal `href` destinations and `#hash` IDs in `dist/`, local `img`/`cover` assets in `dist/` or `public/`, and no `javascript:` or `data:` URLs in hrefs/references.
5. Publication parity across `dist/articles/<id>/index.html`, `dist/articles/<id>.md` (starting with `# <title>` without frontmatter), `#articles-catalog`, `#discovery-catalog`, `rss.xml` and `sitemap-*.xml`.
6. Draft isolation for draft IDs, titles, draft-only tags, draft-only subcategories and draft-only headings across HTML, catalogs, RSS, sitemaps, Markdown exports and gzip-decoded Pagefind fragments (`pagefind_dcd` + JSON in Pagefind 1.6.0). Undecodable fragment formats fail with a specific diagnostic.
7. Search index: exactly one `en` language in `pagefind-entry.json`, `page_count` equal to published article count and fragment URLs matching published article URLs.
8. Showcase isolation: `/dev/components` absent from generated paths, raw production HTML, sitemaps, RSS, catalogs and decompressed Pagefind fragments.
9. Math typesetting: report flattened slash fractions with the source line and a `\frac{...}{...}` suggestion in inline and display math, including literal component strings. Ignore fenced and inline code, JSX and HTML comments, conventional quotients, text-like commands and URLs.

Use `--content <dir> --dist <dir> --public <dir>` to run against isolated temporary fixture directories without touching the repository.

### Authoring tests

- `tests/authoring.spec.ts` covers the dev-only `/dev/components/` route (HTTP 200, `noindex`, all 8 components plus References, two independent KnowledgeChecks, localized polite feedback, hint and zero-JS explanation disclosures, selection across `localechange`, print rules, 390px/1440px overflow), production 404 for `/dev/components` and `/dev/components/`, and zero KnowledgeChecks on published sample articles.
- `tests/content-validation.spec.ts` verifies the live validator exits 0 and builds isolated `fs.mkdtempSync` fixtures (cleaned up in `finally`) proving malformed YAML, duplicate taxonomy slugs, skipped headings, missing assets, broken `#hash` links, duplicate `seriesOrder`, draft leaks (HTML, catalog, Pagefind) and showcase leaks (dist, sitemap) each fail with specific diagnostics.

Test both languages and themes at 320, 390, 931, 1280, 1440 and 1728 pixels across all three reading widths. Check horizontal overflow, drawer focus, sidebar collapse, sidebar resize bounds and the largest text size. Inspect long equations, diagrams, copy controls, dropdown and command palette keyboard navigation and the mobile contents disclosure at 1440×900 and 390×844.

Future authoring skills can automate source review, example checks or diagram selection. Read the live schema and component interfaces in each skill. Keep one publication filter and one test workflow. Document any new component here and cover it with a representative article and browser assertion.
