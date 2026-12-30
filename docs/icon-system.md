# Icon System

Practical engineering contract for UI icons in the journal. Follow it when
adding or changing any icon in Astro pages, components or React islands.

## Single source of truth

- `src/lib/icons.ts` owns every path: `iconPaths` maps each semantic
  `IconName` to its SVG `d` string, and `createIconSvg(name, size)` builds the
  same markup for client scripts.
- `src/components/Icon.astro` renders `<Icon name="..." />` from `iconPaths`
  and is the default choice in Astro templates.
- React islands import `iconPaths` directly. Do not add a second icon library
  or a parallel path table.

## Naming convention

- Use lowercase kebab-case semantic names: `folder`, `folder-open`, `book-open`,
  `copy`, `check`, `chevron`, `arrow-up`, `sidebar-collapse`.
- One semantic concept = one icon. Reuse `copy` instead of adding `duplicate`
  and `check` instead of `tick`. Name by meaning, not by shape or a single
  screen.
- Add a new key to `iconPaths`; `IconName` picks it up automatically.

## Geometry standard

Every icon uses the same 24px grid and stroke treatment:

```svg
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
  <path d="..." />
</svg>
```

`Icon.astro` and `createIconSvg` already apply these attributes. Keep new
paths inside the 24×24 grid with matching optical weight; do not introduce a
second stroke width or filled glyph unless it is a deliberately separate brand
mark.

## Size tokens and usage map

Use the shared tokens in `src/styles/tokens.css` instead of raw pixel sizes:

| Token | Value | Usage |
| --- | --- | --- |
| `--icon-xs` | `0.875rem` / `14px` | Inline metadata, chevrons, compact chips |
| `--icon-sm` | `1rem` / `16px` | Default inline, button and article-action icons |
| `--icon-md` | `1.125rem` / `18px` | Navigation, sidebar and toolbar icons |
| `--icon-lg` | `1.25rem` / `20px` | Topic and feature card icon tiles |

```css
.topic-icon svg {
  width: var(--icon-md);
  height: var(--icon-md);
}
```

## Accessibility

- Decorative icons carry `aria-hidden="true"` (and `focusable="false"` where
  helpful, especially for inline SVG). `Icon.astro` and `createIconSvg` set
  `aria-hidden="true"` by default.
- Icon-only interactive controls need a localized accessible name. Render
  `aria-label` through `aria(...)` from `src/lib/i18n.ts` (with a `pair(en, zh)`
  entry) and keep any visible tooltip/title localized too. Never rely on the
  icon name alone.
- Pair meaningful icons with visible text where possible; do not repeat the
  visible label as the icon's own accessible name.

## Hygiene rule

**NEVER hardcode duplicate inline SVG path strings for standard UI icons in
Astro pages or React islands.** Always add the path to `src/lib/icons.ts`
first, then import `Icon.astro` or `iconPaths`. This keeps geometry,
accessibility attributes and naming in one place and prevents drift between
static markup and client-rendered controls.
