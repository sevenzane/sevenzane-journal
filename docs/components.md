# Article component catalog

Authoritative interfaces live in the components themselves (`src/components/content/`), the article schema in `src/content.config.ts`, and `References.astro`. Import `.astro` components with the `.astro` suffix and React components without an extension. From a top-level MDX file in `src/content/articles/`, use `../../components/content/`; adjust `../../` for nested articles.

A copy-ready, draft-first template is in [article-template.mdx](./article-template.mdx). Never add quiz or showcase demonstrations to existing published sample articles just to exercise a component; use the development showcase instead.

## Authoring Studio

Run `pnpm new:article` for an MDX starter with depth-aware imports. Start `pnpm dev` locally and follow **Authoring Studio** in the footer to **`/dev/components/`**. Open a draft by title or expand a component snippet. Activate the matching import in the starter before pasting the example. Code stays selectable without JavaScript.

- `src/dev/ComponentShowcase.astro` lives outside `src/pages/`. An inline Astro integration in `astro.config.mjs` registers it through `injectRoute` **only when `command === "dev"`**.
- Production builds never emit the route: `/dev/components` and `/dev/components/` return **404** on `pnpm preview`, and `pnpm check:content` checks generated paths, raw HTML, sitemaps, RSS, catalogs and decompressed Pagefind fragments.
- The page sets `noindex` on `Layout` (rendering `<meta name="robots" content="noindex, nofollow">`) and `data-pagefind-ignore` on its content root.
- It renders Callout (all four types), ConceptCard, ComparisonTable, ArchitectureDiagram, MermaidDiagram, Chart, GradientDescentSimulator, two independent KnowledgeCheck instances and sample References.

### Design Lab & Motion Playground

Follow **Design Lab & Motion Playground** in the Studio jump links or open `/dev/components/#studio-design-lab` locally. The masthead language and theme controls apply to the lab. Article titles and bilingual type specimens keep their original languages.

| Panel | What to try |
| --- | --- |
| Color & Material | Compare paper, sidebar, subtle and elevated surfaces against two glass treatments over the same type. Switch themes to inspect the blur and contrast. |
| Typography (EN/ZH) | Adjust the font size in **Aa**. Compare English and Chinese serif and sans specimens, monospace code and tabular figures. The specimens follow the saved reading line height. |
| Icon System | Compare the same 1.7-stroke glyphs at 14, 16, 18 and 20 px in muted, ink and accent colors. |
| Interactive States | Compare normal, hover, current, pressed, disabled and focus-visible rows. Press a bookmark to feel the glyph move inside its fixed 44 px button. |
| Navigation Tree Lab | Choose 220, 268, 320 or 420 px. The frame fits the available column. Fold the sample category and subcategory and compare the current article with its dotted series entry. The disclosures leave the main tree unchanged. |
| Search Palette Preview | Focus the fixed sample query. Use ↑, ↓, Home, End or pointer movement to select a single result. Enter or a click copies its title into the preview field. |
| Motion Curves Playground | Set a duration from 140 to 420 ms in 20 ms steps (default 280 ms). Play or replay the four tracks together. Drag progress to 25% to compare the spring overshoot with linear, ease-out and settle. |
| Floating Surfaces | Compare the popover and dialog shadows on glass with the drawer's opaque sidebar surface. |
| Scroll Motion & Edge Fade | Scroll the excerpt with a pointer or keyboard. A fade marks each edge with more text. The card below reveals once on entry. Replay it to inspect the flat 10 px rise and fade. |
| Accessibility Lab | Toggle reduced motion for instant transitions or inspect the actual control bounds against the 44 × 44 px target. Both toggles stay local to the lab across client-side navigation and reset on reload. System reduced motion takes precedence. |

## Shared contracts

### Accessibility and print

- The layout supplies the page `<h1>` from `title`. Author body headings start at `##` (H2) with `###` (H3) subsections, never skipping levels. Heading text must be descriptive, nonempty and unique per page.
- Figures link graphics to their `<figcaption>` or caption `<caption>` with `aria-describedby` where supported (MermaidDiagram, Chart). Static SVG diagrams use `role="img"` and an `aria-label`. Loading and unavailable messages are localized and marked `data-pagefind-ignore`.
- Wide blocks that need scrolling keep their `.table-wrap` / `.katex-display` / `pre` continuation cues and clear them in `@media print`. Print uses a single black-on-white column and hides reader and interactive controls. KnowledgeCheck additionally prints its explanation disclosure (even when closed on screen) and hides its submit button and live feedback text.
- Use semantic tokens only: `--surface-subtle`, `--surface-hover`, `--surface-selected`, `--paper`, `--ink`, `--muted`, `--border-subtle`, `--border-control`, `--radius-card`, `--radius-control`, `--accent`, `--tip-border` and `--cue`. Never hardcode hex colors that break one of the themes.

### Units, numbers and provenance

- Define every symbol and unit in adjacent prose or in the component props (`unit`, `seriesName`, `xPrefix`, `caption`).
- State assumptions and distinguish analytical results from illustrative data. Check numerical values independently (for example, `2 × layers × KV heads × head_dim × bytes` for FP16 KV cache per token).
- Label approximate or measured empirical data with provenance and cite primary sources in `references`.

### Localization

- Interface copy (buttons, disclosure labels, loading messages, feedback status) uses `pair(en, zh)` entries in `src/lib/i18n.ts` via `<Ui>` or `translate(locale, key)`. Never hardcode UI-only labels in one language.
- Authored question text, options, hints, explanations, table cells, captions and references stay in their original language (`lang="en"` by default). Layout's `localechange` event switches interface labels without rewriting authored content.
- Pagefind indexes authored English article content. Keep quiz controls and other UI chrome under `data-pagefind-ignore` and out of Pagefind body text.

### Hydration and lifecycle

- Static explanations (Callout, ConceptCard, ComparisonTable, ArchitectureDiagram, KnowledgeCheck) ship complete HTML from Astro and do not require React hydration.
- Use React with `client:visible` for `MermaidDiagram`, `Chart` and `GradientDescentSimulator`. Keep critical explanation in prose or captions before hydration so an unhydrated figure never hides the point of the section.
- React islands use `useTheme()` to re-render on theme changes and `useLocale()` to track interface language. Reserve figure space and expose `aria-busy` while rendering.
- KnowledgeCheck binds on `astro:page-load` and `astro:after-swap` and releases its listeners on `astro:before-swap` so `<ClientRouter />` navigation never leaks or duplicates handlers.

---

## 1. Callout

**Source:** `src/components/content/Callout.astro` (static Astro)

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `type` | `"note" \| "tip" \| "warning" \| "concept"` | `"note"` | Note uses slate, tip sage, warning terracotta and concept violet accents. |
| `title` | `string` | capitalized `type` (`"Note"`, etc.) | Authored heading inside the callout header; write it in the content language. |

Slot: short Markdown/MDX prose or inline emphasis. Renders `<aside class="panel callout ...">` with an icon (`info` for note, otherwise matching icon) plus a `<strong>` title. Icons are visual cues paired with the text label, not the sole carrier of meaning.

```mdx
<Callout type="warning" title="Check the neighborhood">
  A learning rate that converges on one curvature can oscillate on another.
</Callout>
```

## 2. ConceptCard

**Source:** `src/components/content/ConceptCard.astro` (static Astro)

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `term` | `string` | yes | Ink-colored, strong-weight term (not link-styled violet). |
| `intuition` | `string` | yes | Plain-language intuition sentence. |
| `takeaway` | `string` | yes | Rendered after the component's static English label `"Takeaway"`. |

Place a formal definition, equation or supporting note in the MDX slot between the intuition and takeaway. Follow the [mathematical typesetting standard](../AGENTS.md#mathematical-typesetting). Both `$...$` and `$$...$$` support `\frac{...}{...}`. Keep even a compound fraction inline when it reads well, or display a formula for emphasis. Never flatten a fraction into slash notation.

## 3. ComparisonTable

**Source:** `src/components/content/ComparisonTable.astro` (static Astro)

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `headers` | `string[]` | yes | Column headers rendered as `<th scope="col">`. |
| `rows` | `string[][]` | yes | Each row array must match `headers.length`. First cell renders `<th scope="row">`, remaining cells `<td>`. |
| `caption` | `string` | yes | Accessible `<caption>` describing what is compared. |

All header, row and caption strings support inline `$...$` math. For example, write `rows={[["$0 < \\eta a < 1$", "Decreases"]]}`. Double backslashes in JavaScript strings, including arrays. In a quoted MDX attribute, use a single backslash as in `caption="Values of $f(x)=\frac{x^2}{2}$"`.

`renderInlineMath` in `src/lib/inline-math.ts` renders these strings and the KnowledgeCheck fields with KaTeX at build time. Plain text is HTML-escaped. Invalid TeX fails the build. Use `\$` for a literal dollar and keep spaces outside the delimiters. Put display equations in the surrounding MDX.

Wrapped in `.table-wrap` for bounded horizontal scrolling with a zero-JS scroll cue; cleared in print. Keep cell strings concise and put long discussion in prose.

## 4. ArchitectureDiagram

**Source:** `src/components/content/ArchitectureDiagram.astro` (static Astro)

| Prop | Type | Required | Notes |
| --- | --- | --- | --- |
| `modules` | `string[]` | yes | Ordered short labels (aim for 2–6 modules of ~1–3 words so SVG boxes do not clip). |
| `caption` | `string` | yes | `<figcaption>` explanation of the flow. |

Renders `<figure class="panel wide-content">` with two inline SVGs: a horizontal pipeline (`viewBox` width `152 * modules.length`) for wide viewports and a vertical stack for narrow (`≤ 620px`) viewports. Each SVG has `role="img"` and `aria-label` built by joining module labels with `" to "`; boxes use `--surface-subtle`, `--border-control` and `--ink`. Linear pipelines only — use MermaidDiagram for branching or cycles.

## 5. MermaidDiagram

**Source:** `src/components/content/MermaidDiagram.tsx` (React island — add `client:visible`)

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `source` | `string` | required | Trusted Mermaid source string (pass via `{"flowchart TD\n ..."}` expression). Rendered with `securityLevel: "strict"`. |
| `caption` | `string` | required | `<figcaption>` with unique generated id referenced by `aria-describedby`. |
| `responsive` | `boolean` | `false` | When `true`, observes container width; at `≥ 600px` rewrites leading `flowchart TD` to `flowchart LR`. Write `flowchart TD` explicitly to use this behavior. |

Behavior and accessibility:
- Hydrates on visibility (`client:visible`) and renders on theme change through `useTheme()`. Serialization queue keeps shared Mermaid initialization and rendering together.
- Wrapper `.mermaid-view` exposes `role="img"`, `aria-busy` while loading, `aria-label` using localized `ui.diagram` / `ui.diagramUnavailable`, and `aria-describedby` pointing to the caption.
- Loading (`ui.loadingDiagram`) and failure (`ui.diagramUnavailable`) messages use `FigureMessage` with `data-pagefind-ignore`.
- Keep node text short and authored in English content language; put the detailed explanation in the caption and surrounding prose.

## 6. Chart

**Source:** `src/components/content/Chart.tsx` (React island — add `client:visible`, ECharts line chart)

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `labels` | `string[]` | required | X-axis category labels; must have the same length as `values`. |
| `values` | `number[]` | required | Numeric series values plotted untouched. |
| `caption` | `string` | required | Must state axes, units, assumptions and provenance. |
| `seriesName` | `string` | `undefined` | Series label prepended to the accessible summary. |
| `xPrefix` | `string` | `""` | Prefix in tooltips and accessible label (for example `"Update "`). |
| `unit` | `string` | `""` | Unit appended after the formatted value (for example `"GiB"`). |
| `format` | `"raw" \| "percent" \| "fixed"` | `"raw"` | `percent` multiplies displayed values by 100 and appends `%`; `fixed` uses fixed decimals with trailing zero trimming; `raw` prints the number as-is. |
| `decimals` | `number` | `1` | Decimal places for `percent` and `fixed` tooltips / accessible labels. |

Accessibility and localization: `<div class="chart" role="img" aria-busy={!ready} aria-describedby={captionId} aria-label={...}>` lists every point formatted with its unit (without tooltip HTML injection) and links to `<figcaption>`. Canvas re-initializes on theme change and resizes with `ResizeObserver`. `loadingChart` message is localized through `FigureMessage` and excluded from Pagefind. Authored `labels` and `caption` remain in their original language.

## 7. GradientDescentSimulator

**Source:** `src/components/content/GradientDescentSimulator.tsx` (React island — embed `<GradientDescentSimulator client:visible />` with no props)

- Objectives: quadratic `x²/2` (gradient `x`), steep bowl `2x²` (gradient `4x`), and double well `(x² − 1)²/4` (gradient `x(x² − 1)`).
- Controls: learning rate `η` (0.01–1, step 0.01, default 0.2), momentum `β` (0–0.95, step 0.05, default 0), initial position `x₀` (−2.5–2.5, step 0.1, default 2). Objective selector uses the shared `bindDropdown` popover contract (`src/lib/dropdown.ts`).
- Stopping conditions: divergence when `|x| > 12`, stationarity when `|g(x)| < 0.0001` and `|β·Δx| < 0.0001`, or 200 steps. Step, Play/Pause and Reset buttons plus SVG trajectory and loss-history plots.
- Root `<section>` carries `data-pagefind-ignore` and `lang={locale}`. All labels, button text and status come from `src/lib/i18n.ts` pairs and follow `useLocale()`. The status line (`<strong role="status" aria-live="polite" aria-atomic="true">`) announces ready, running, converged, oscillating, diverging and step-limit states politely.
- In prose before the simulator, explain the initial conditions and give readers a concrete prediction to test.

## 8. KnowledgeCheck

**Source:** `src/components/content/KnowledgeCheck.astro` (static Astro with progressive script; no React island)

```ts
interface KnowledgeCheckOption {
  text: string;
  correct?: boolean; // exactly one option in the array must be true
}

interface Props {
  id?: string;       // optional; stable id matching /^[A-Za-z][A-Za-z0-9_-]*$/
  question: string;  // required, nonempty
  options: KnowledgeCheckOption[]; // required, 2 to 6 options
  hint?: string;     // optional, nonempty when supplied
  explanation: string; // required, nonempty
  lang?: string;     // authored content language, default "en"
}
```

The `question`, `options[].text`, `hint` and `explanation` fields support [inline math](#3-comparisontable) without client JavaScript. Give formula choices a short text label, for example `{ text: "A. $\\eta = 1$" }`, so each radio has an accessible name even when a reader skips MathML.

Render-time validation (throws a descriptive `Error` that fails the page build/render rather than shipping a broken quiz):
- `options` must be an array of 2–6 items and each `option.text` must be nonempty.
- Exactly one option must have `correct: true` (count of correct options must equal 1).
- `question` and `explanation` must be nonempty strings; `hint`, when provided, must be nonempty.
- `id`, when provided, must start with a letter and contain only letters, digits, hyphens or underscores; when omitted an auto-unique `auto-...` fallback is generated.

Markup and behavior:
- Native `<fieldset>` root (`class="knowledge-check"`) with `<legend>` question and native radio inputs sharing one unique group `name="kc-" + id` (fieldset `id="kc-" + id`). Arrow keys and Tab work natively; each radio label is at least 44px high.
- Optional hint sits in native `<details class="kc-hint">` and explanation in native `<details class="kc-explanation">`. Both disclosures open without JavaScript, so explanation is always readable without JS.
- **Check answer** `<button type="button" class="kc-check">` evaluates the currently checked radio and updates `<p class="kc-status" role="status" aria-live="polite" aria-atomic="true">` with `data-state` equal to `unanswered`, `incorrect` or `correct` (mirrored on the fieldset `data-state`).
- UI strings use `ui.kcCheck`, `ui.kcHint`, `ui.kcExplanation`, `ui.kcUnanswered`, `ui.kcIncorrect` and `ui.kcCorrect` pairs in `src/lib/i18n.ts` (and `<Ui>` spans translated by Layout's `syncLocale`).
- Authored question, options, hint body and explanation body carry `lang={lang}` (default `"en"`) and are never translated or overwritten when the interface switches between English and Simplified Chinese. Selected radio options persist across `localechange` because locale updates only touch label/status text.
- Listeners bind once per root using an `AbortController` on `astro:page-load` / `astro:after-swap` (and initial module evaluation) and clean up on `astro:before-swap`. Each instance queries its own `fieldset` subtree, so multiple KnowledgeChecks on one page never share or clear each other's state.
- Root carries `data-pagefind-ignore` so quiz questions, options and feedback never enter the search index.
- Print (`src/styles/prose.css` `@media print`): hides `.kc-actions`, `.kc-check` and `.kc-status`, avoids splitting the card across pages, and forces `.kc-explanation-body` (and hint body) visible even when `<details>` is closed on screen.

## References and citations

**Sources:** `src/components/References.astro`, `src/content.config.ts`, `src/components/ArticleToolbar.astro` and `src/lib/reader-actions.ts`.

Frontmatter `references` is an optional array (defaults to `[]`):

```yaml
references:
  - text: Vaswani et al. (2017), Attention Is All You Need.
    url: https://arxiv.org/abs/1706.03762
  - text: Nocedal and Wright (2006), Numerical Optimization, 2nd edition, Springer.
```

Schema rules (`src/content.config.ts` and `pnpm check:content`):
- `text` is required and must be a nonempty string after trimming.
- `url` is optional; when present it must be a valid **HTTP or HTTPS** URL (`/^https?:\/\//i`). `javascript:`, `data:`, `ftp:` and malformed URLs are rejected.

Rendering (`References.astro`):
- Renders `<section class="references">` with a localized `<h2>` (`ui.references`, `data-pagefind-ignore`) and `<ol lang="en">` of authored entries, only when `references.length > 0`.
- Entries with `url` render `<a href={url} rel="noopener noreferrer">`; entries without render plain text. Authored reference text stays in its original language.
- Placed automatically after `.prose` on article pages (and explicitly in the showcase). In print, external reference URLs are appended visibly as `(https://...)` by `prose.css`.

Generated citations (separate from `references`):
- `ArticleToolbar.astro` offers **Cite** with two simultaneous `role="group"` sections (**Plain text** and **BibTeX**, not tabs), both rendered together and generated by `reader-actions.ts` from canonical article metadata (`post.data.title`, `site.name` as organization, canonical URL, publication year). `escapeBibTeX` escapes BibTeX special characters. These citation formats cite the journal article itself; they do not enumerate the bibliography in `references`.
- Markdown exports at `/articles/<id>.md` intentionally omit YAML frontmatter and begin with `# <title>` (followed by the raw MDX/Markdown body). Mention the primary sources in body prose as well if readers of `.md` exports need direct citations.

## Illustration and cover contract

- Frontmatter `cover` is optional `{ src, alt, caption? }` with nonempty `src` and `alt`. An authored `cover` always wins on the article detail page, rendered in `<figure lang="en">` with `<img src alt>` and optional `<figcaption>`.
- On Home's featured card, `TopicIllustration.astro` resolves an authored cover first, otherwise a decorative wireframe variant selected by category, subcategory and tag slugs (`data-illustration`), and renders wireframes `aria-hidden` using `currentColor` and CSS tokens.
- Root-relative `cover.src` files live in `public/` and are copied to `dist/` **even when the article is a draft**. Never put confidential, private or unpublished asset files in `public/`; `pnpm check:content` checks that every `cover.src` and `<img src>` exists in `dist/` or `public/`, not that an asset is private.
