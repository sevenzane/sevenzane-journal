import { DEFAULT_FILTER, filterCatalog, type CatalogItem } from "./catalog";
import { currentLocale, translate, type Key } from "./i18n";
import { createIconSvg } from "./icons";
import {
  bookmarkResults,
  emptyResults,
  mixedResults,
  suggestions,
  type ArticleHit as Hit,
  type Destination,
  type DiscoveryItem,
  type Heading,
} from "./discovery";
import { onBookmarksChange, readBookmarks, readRecent } from "./reader-store";
import { cancelContentFocus, requestContentFocus } from "./navfocus";

const limit = 10;
const batchSize = 16;
type SearchKey =
  "prompt" | "noBookmarks" | "searching" | "found" | "empty" | "unavailable";
type Segment = { text: string; mark: boolean };

const groupLabels = {
  heading: "matchHeading",
  recent: "recentlyViewed",
  quick: "quickLinks",
  article: "articles",
  topics: "topics",
} as const satisfies Record<string, Key>;
const resultIcons = {
  article: "doc",
  recent: "doc",
  heading: "hash",
  category: "folder",
  subcategory: "folder",
  tag: "tag",
  series: "book-open",
  quick: {
    articles: "files",
    topics: "tag",
    series: "book-open",
    archive: "archive",
  },
} as const;

// Keep the first match inside the two-line clamp with room to read around it.
const lead = 48;
const trail = 112;
const marks = /<mark>([\s\S]*?)<\/mark>/gi;
const edgeLead = /^[\s\p{P}]+/u;
const edgeTrail = /[\s\p{P}]+$/u;
const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
const textOf = (segments: Segment[]) =>
  segments.map((segment) => segment.text).join("");

function decodeEntities(text: string) {
  return text.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi,
    (
      match,
      hex: string | undefined,
      decimal: string | undefined,
      name: string | undefined,
    ) => {
      if (hex !== undefined || decimal !== undefined) {
        const code = parseInt(
          hex ?? decimal ?? "",
          hex !== undefined ? 16 : 10,
        );
        return code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      }
      return entities[name?.toLowerCase() ?? ""] ?? match;
    },
  );
}

function pushSegment(segments: Segment[], text: string, mark: boolean) {
  if (!text) return;
  const previous = segments[segments.length - 1];
  if (previous && !mark && !previous.mark) previous.text += text;
  else segments.push({ text, mark });
}

// Pagefind marks its matches; everything else stays literal text. Entities are
// decoded as data, never assigned as HTML, and outer whitespace or punctuation
// stays visible outside the highlighted range.
function parseMarks(excerpt: string): Segment[] {
  const segments: Segment[] = [];
  let index = 0;
  const push = (raw: string, mark: boolean) => {
    const text = decodeEntities(raw);
    if (!text) return;
    if (!mark) {
      pushSegment(segments, text, false);
      return;
    }
    const lead = text.match(edgeLead)?.[0] ?? "";
    const rest = text.slice(lead.length);
    const trail = rest.match(edgeTrail)?.[0] ?? "";
    const core = rest.slice(0, rest.length - trail.length);
    pushSegment(segments, lead, false);
    pushSegment(segments, core, true);
    pushSegment(segments, trail, false);
  };
  for (const match of excerpt.matchAll(marks)) {
    const at = match.index!;
    if (at > index) push(excerpt.slice(index, at), false);
    push(match[1], true);
    index = at + match[0].length;
  }
  if (index < excerpt.length) push(excerpt.slice(index), false);
  return segments;
}

const markedTerms = (segments: Segment[]) =>
  segments
    .filter((segment) => segment.mark)
    .map((segment) => segment.text.toLowerCase())
    .filter(Boolean);

function isQuotedPhrase(query: string) {
  return /^".*"$/s.test(query.trim());
}

function queryTokens(query: string) {
  return [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])];
}

function commonPrefixLength(a: string, b: string) {
  const max = Math.min(a.length, b.length);
  let index = 0;
  while (index < max && a[index] === b[index]) index++;
  return index;
}

function plausibleHit(hit: Hit, tokens: string[]) {
  const excerpt = hit.excerpt ?? "";
  // A title-only match has no excerpt marks and stays valid.
  if (!/<mark>[\s\S]*?<\/mark>/i.test(excerpt)) return true;
  const terms = markedTerms(parseMarks(excerpt));
  return terms.some((term) =>
    tokens.some((token) => {
      const threshold = Math.min(3, token.length);
      return (
        term === token ||
        term.startsWith(token) ||
        (term.length >= threshold &&
          commonPrefixLength(term, token) >= threshold)
      );
    }),
  );
}

function highlight(text: string, query: string): Segment[] {
  const tokens = queryTokens(query).sort((a, b) => b.length - a.length);
  if (!tokens.length) return [{ text, mark: false }];
  const pattern = tokens
    .map((token) => {
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      // ASCII terms match whole words; CJK and other scripts match substrings.
      return /^[\x00-\x7f]+$/.test(token)
        ? `(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`
        : escaped;
    })
    .join("|");
  const matcher = new RegExp(pattern, "giu");
  const segments: Segment[] = [];
  let index = 0;
  for (const match of text.matchAll(matcher)) {
    const at = match.index!;
    if (at > index) pushSegment(segments, text.slice(index, at), false);
    pushSegment(segments, match[0], true);
    index = at + match[0].length;
  }
  if (index < text.length) pushSegment(segments, text.slice(index), false);
  return segments.length ? segments : [{ text, mark: false }];
}

function slice(segments: Segment[], start: number, end: number): Segment[] {
  const out: Segment[] = [];
  let offset = 0;
  for (const segment of segments) {
    const from = Math.max(start - offset, 0);
    const to = Math.min(end - offset, segment.text.length);
    if (to > from)
      out.push({ text: segment.text.slice(from, to), mark: segment.mark });
    offset += segment.text.length;
  }
  return out;
}

// The result title already leads the row, so drop it from the excerpt.
function titlePrefixLength(text: string, title: string) {
  const prefix = title.trim();
  if (
    !prefix ||
    text.slice(0, prefix.length).toLowerCase() !== prefix.toLowerCase()
  )
    return 0;
  const separator = text.slice(prefix.length).match(/^[\s.,:;—–-]+/)?.[0] ?? "";
  return prefix.length + separator.length;
}

function dropTitle(segments: Segment[], title: string): Segment[] {
  const text = textOf(segments);
  const cut = titlePrefixLength(text, title);
  return cut ? slice(segments, cut, text.length) : segments;
}

function center(segments: Segment[]): Segment[] {
  const text = textOf(segments);
  const first = segments.findIndex((segment) => segment.mark);
  if (first < 0) return segments;
  const start = textOf(segments.slice(0, first)).length;
  let from = Math.max(0, start - lead);
  let to = Math.min(text.length, start + trail);
  if (from > 0) {
    const space = text.indexOf(" ", from);
    if (space > from && space < start) from = space + 1;
  }
  if (to < text.length) {
    const space = text.lastIndexOf(" ", to);
    if (space > start) to = space;
  }
  const windowed = slice(segments, from, to).map((segment) => ({ ...segment }));
  if (!windowed.length) return segments;
  windowed[0].text = windowed[0].text.replace(/^\s+/, "");
  windowed[windowed.length - 1].text = windowed[
    windowed.length - 1
  ].text.replace(/\s+$/, "");
  const trimmed = windowed.filter((segment) => segment.text !== "");
  return [
    ...(from > 0 ? [{ text: "…", mark: false }] : []),
    ...trimmed,
    ...(to < text.length ? [{ text: " …", mark: false }] : []),
  ];
}

function excerptSegments(
  hit: Hit,
  item: CatalogItem | undefined,
  query: string,
): Segment[] {
  const title = hit.meta.title;
  const marked = (segments: Segment[]) =>
    segments.some((segment) => segment.mark);
  let segments = dropTitle(parseMarks(hit.excerpt ?? ""), title);
  // A title-only match leaves the body window without a hit: prefer the
  // description, then the page text, and highlight the query in either.
  if (!marked(segments)) {
    const description = item?.description ?? "";
    segments = highlight(
      description.slice(titlePrefixLength(description, title)),
      query,
    );
  }
  if (!marked(segments) && hit.content)
    segments = highlight(
      hit.content.slice(titlePrefixLength(hit.content, title)),
      query,
    );
  return center(segments);
}

function metadataHit({ url, description, title }: CatalogItem): Hit {
  return { url, excerpt: description, meta: { title } };
}

async function search(
  query: string,
  catalog: CatalogItem[],
  isStale: () => boolean = () => false,
) {
  if (import.meta.env.DEV) {
    const matches = filterCatalog(catalog, { ...DEFAULT_FILTER, query });
    return {
      total: matches.length,
      hits: matches.slice(0, limit).map(metadataHit),
    };
  }
  const path = "/pagefind/pagefind.js";
  const engine = await import(/* @vite-ignore */ path);
  if (isStale()) return { total: 0, hits: [] };
  const { results }: { results: { data(): Promise<Hit> }[] } =
    await engine.search(query);
  if (isStale()) return { total: 0, hits: [] };
  const quoted = isQuotedPhrase(query);
  const tokens = queryTokens(query);
  const valid: Hit[] = [];
  for (let start = 0; start < results.length; start += batchSize) {
    if (isStale()) return { total: 0, hits: [] };
    const batch = await Promise.all(
      results.slice(start, start + batchSize).map((hit) => hit.data()),
    );
    if (isStale()) return { total: 0, hits: [] };
    for (const hit of batch)
      if (quoted || plausibleHit(hit, tokens)) valid.push(hit);
  }
  return {
    total: valid.length,
    hits: valid.slice(0, limit),
  };
}

function articlePath(url: string) {
  return new URL(url, location.origin).pathname.replace(
    /\/(index\.html)?$/,
    "",
  );
}

// Read from the current page on every open and search. The dialog persists
// across ClientRouter swaps, but the article and its copy controls do not.
function liveHeadings(): Heading[] {
  return Array.from(
    document.querySelectorAll("article[data-post-id] .prose :is(h2, h3)[id]"),
    (heading) => {
      let text = heading.getAttribute("aria-label")?.trim();
      if (!text) {
        const copy = heading.cloneNode(true) as Element;
        copy.querySelector(".heading-anchor")?.remove();
        text = copy.textContent ?? "";
      }
      return { id: heading.id, text, level: heading.tagName === "H2" ? 2 : 3 };
    },
  );
}

let boundSearch: HTMLDialogElement | null = null;
let bookmarkController: AbortController | undefined;

export function bindSearch() {
  const dialog = document.querySelector<HTMLDialogElement>("#site-search")!;
  if (boundSearch === dialog) return;
  boundSearch = dialog;
  bookmarkController?.abort();
  bookmarkController = new AbortController();
  const trigger = document.getElementById("open")!;
  const input = dialog.querySelector("input")!;
  const clearButton = dialog.querySelector<HTMLButtonElement>(".search-clear")!;
  const status = dialog.querySelector<HTMLElement>('[role="status"]')!;
  const scopes = dialog.querySelectorAll<HTMLButtonElement>("[data-scope]");
  const suggested = dialog.querySelector<HTMLElement>("#search-suggestions")!;
  const taxonomy: DiscoveryItem[] = JSON.parse(
    document.getElementById("discovery-catalog")!.textContent!,
  );
  const results = dialog.querySelector<HTMLElement>("#results")!;
  const catalog: CatalogItem[] = JSON.parse(
    document.getElementById("articles-catalog")!.textContent!,
  );
  const articles = new Map(
    catalog.map((item) => [articlePath(item.url), item]),
  );
  let statusKey: SearchKey = "prompt";
  let count = 0;
  let topics = 0;
  let sections = 0;
  let savedOnly = false;
  let composing = false;
  let rows: Destination[] = [];
  const optionNodes: HTMLAnchorElement[] = [];
  let active: HTMLAnchorElement | undefined;
  let lastPointer: { x: number; y: number } | undefined;
  let timer: number;
  let version = 0;
  let closeByNavigation = false;
  let opener: HTMLElement | null = null;

  function syncClear() {
    clearButton.hidden = !input.value;
  }

  function cancelPending() {
    version++;
    clearTimeout(timer);
  }

  // Abandon pending work and any painted highlights without disturbing focus.
  function invalidate() {
    cancelPending();
    CSS.highlights?.delete("search-match");
    active = undefined;
    input.removeAttribute("aria-activedescendant");
    rows = [];
    optionNodes.length = 0;
    results.replaceChildren();
    suggested.replaceChildren();
    suggested.hidden = true;
  }

  function refresh() {
    const locale = currentLocale();
    if (statusKey === "prompt") status.dataset.visual = "hidden";
    else delete status.dataset.visual;
    status.textContent =
      topics || sections
        ? [
            translate(
              locale,
              count === 1 ? "articleCount" : "articlesCount",
              count,
            ),
            topics &&
              translate(
                locale,
                topics === 1 ? "topicCount" : "topicsCount",
                topics,
              ),
            sections &&
              translate(
                locale,
                sections === 1 ? "headingCount" : "headingsCount",
                sections,
              ),
          ]
            .filter(Boolean)
            .join(" · ")
        : translate(locale, statusKey, count);
    input.setAttribute(
      "aria-label",
      translate(locale, savedOnly ? "bookmarkPrompt" : "searchArticles"),
    );
    input.placeholder = translate(
      locale,
      savedOnly ? "bookmarkPrompt" : "placeholder",
    );
    for (const label of results.querySelectorAll<HTMLElement>(
      ".result-group-label [data-group-label]",
    ))
      label.textContent = translate(locale, label.dataset.groupLabel as Key);
    rows.forEach((row, index) => {
      const link = optionNodes[index];
      const badge = link.querySelector(".result-kind");
      if (badge) badge.textContent = translate(locale, row.label);
      if (row.kind === "quick")
        link.querySelector("strong")!.textContent = translate(
          locale,
          row.title,
        );
    });
    for (const time of results.querySelectorAll<HTMLElement>("[data-minutes]"))
      time.textContent = translate(locale, "reading", time.dataset.minutes);
  }
  function setStatus(
    key: SearchKey,
    total = 0,
    topicTotal = 0,
    sectionTotal = 0,
  ) {
    topics = topicTotal;
    sections = sectionTotal;
    statusKey = key;
    count = total;
    refresh();
  }
  function activate(index: number, { scroll }: { scroll: boolean }) {
    const next = optionNodes[index];
    if (!next) return;
    active?.classList.remove("active");
    active?.setAttribute("aria-selected", "false");
    active = next;
    active.classList.add("active");
    active.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", active.id);
    if (scroll) active.scrollIntoView({ block: "nearest", behavior: "instant" });
  }
  function result(
    row: Destination,
    index: number,
    query: string,
    ranges: Range[],
  ) {
    const link = document.createElement("a");
    link.id = "search-hit-" + index;
    link.tabIndex = -1;
    link.setAttribute("role", "option");
    link.setAttribute("aria-selected", "false");
    link.dataset.kind = row.kind;
    link.href = row.url;
    const icon = createIconSvg(
      row.kind === "quick" ? resultIcons.quick[row.title] : resultIcons[row.kind],
      16,
    );
    icon.classList.add("result-icon");
    const title = document.createElement("strong");
    if (row.kind !== "quick") title.lang = "en";
    title.textContent = row.title;
    link.append(icon, title);
    if ("count" in row) {
      const kind = document.createElement("small");
      kind.className = "result-kind";
      link.append(kind);
    }
    const cue = document.createElement("kbd");
    cue.className = "result-enter";
    cue.setAttribute("aria-hidden", "true");
    cue.textContent = "↵ Enter";
    link.append(cue);
    if (row.kind === "heading") link.dataset.level = String(row.level);
    if ("parentName" in row && row.parentName)
      title.textContent = row.parentName + " / " + row.title;
    if (row.kind !== "article") return link;

    const { hit } = row;
    const item = articles.get(articlePath(hit.url));
    if (item) {
      link.href = item.url;
      const meta = document.createElement("div");
      meta.className = "result-meta";
      const category = document.createElement("small");
      category.className = "result-category";
      category.lang = "en";
      category.textContent = [item.category, item.subcategory]
        .filter(Boolean)
        .join(" / ");
      const time = document.createElement("small");
      time.dataset.minutes = String(item.minutes);
      meta.append(category, time);
      link.append(meta);
    }
    const excerpt = document.createElement("span");
    excerpt.className = "excerpt";
    excerpt.lang = "en";
    const segments = excerptSegments(hit, item, query);
    const text = document.createTextNode(textOf(segments));
    excerpt.append(text);
    // Paint matches without introducing markup into the excerpt.
    let offset = 0;
    for (const segment of segments) {
      if (segment.mark && CSS.highlights) {
        const range = new Range();
        range.setStart(text, offset);
        range.setEnd(text, offset + segment.text.length);
        ranges.push(range);
      }
      offset += segment.text.length;
    }
    link.append(excerpt);
    return link;
  }
  function render(next: Destination[], query: string, preferredUrl?: string) {
    rows = next;
    const ranges: Range[] = [];
    // Append directly. Removing groups from a fragment collapses live excerpt ranges.
    let group: HTMLDivElement | undefined;
    for (const [index, row] of rows.entries()) {
      const key = "count" in row ? "topics" : row.kind;
      if (!group || group.dataset.group !== key) {
        group = document.createElement("div");
        group.className = "result-group";
        group.dataset.group = key;
        group.setAttribute("role", "group");
        const label = document.createElement("div");
        label.className = "result-group-label";
        label.id = "search-group-" + key;
        label.setAttribute("role", "presentation");
        if (key === "recent") {
          const clock = createIconSvg("clock", 13);
          clock.classList.add("result-group-icon");
          label.append(clock);
        }
        const text = document.createElement("span");
        text.dataset.groupLabel = groupLabels[key];
        label.append(text);
        group.setAttribute("aria-labelledby", label.id);
        group.append(label);
        results.append(group);
      }
      const link = result(row, index, query, ranges);
      optionNodes.push(link);
      group.append(link);
    }
    if (ranges.length)
      CSS.highlights.set("search-match", new Highlight(...ranges));
    const index = preferredUrl
      ? rows.findIndex((row) => row.url === preferredUrl)
      : 0;
    activate(Math.max(0, index), { scroll: true });
  }

  function offerSuggestions(query: string, scope?: CatalogItem[]) {
    const labels = suggestions(taxonomy, query, scope);
    suggested.hidden = !labels.length;
    for (const label of labels) {
      const button = document.createElement("button");
      button.type = "button";
      button.lang = "en";
      button.dataset.pagefindIgnore = "";
      button.textContent = label;
      button.onclick = () => {
        input.value = label;
        input.focus();
        schedule();
      };
      suggested.append(button);
    }
  }

  function schedule(preferredUrl?: string) {
    invalidate();
    syncClear();
    if (!dialog.open || composing) return;
    const query = input.value.trim();
    if (!query && !savedOnly) {
      render(emptyResults(liveHeadings(), catalog, readRecent()), query);
      setStatus("prompt");
      return;
    }
    const request = version;
    const stale = () => request !== version || !dialog.open;
    async function run() {
      try {
        // Bookmarks is an explicit local metadata search. Only a successful
        // All lookup may be supplemented with topics and live headings.
        const saved = savedOnly ? readBookmarks() : undefined;
        const hits =
          saved && bookmarkResults(catalog, saved, query).map(metadataHit);
        const response = hits
          ? { hits, total: hits.length }
          : await search(query, catalog, stale);
        if (stale()) return;
        const mixed = mixedResults(
          response.hits,
          savedOnly ? [] : taxonomy,
          savedOnly ? [] : liveHeadings(),
          query,
        );
        render(mixed.rows, query, preferredUrl);
        if (mixed.rows.length) {
          setStatus("found", response.total, mixed.topics, mixed.sections);
        } else {
          setStatus(query ? "empty" : "noBookmarks");
          if (query)
            offerSuggestions(
              query,
              saved && bookmarkResults(catalog, saved, ""),
            );
        }
      } catch {
        if (stale()) return;
        invalidate();
        setStatus("unavailable");
      }
    }
    if (!query || savedOnly) void run();
    else {
      setStatus("searching");
      timer = window.setTimeout(run, 120);
    }
  }

  onBookmarksChange(() => {
    if (dialog.open && savedOnly && !composing)
      schedule(active?.getAttribute("href") ?? undefined);
  }, bookmarkController.signal);

  for (const button of scopes) {
    button.onclick = () => {
      savedOnly = button.dataset.scope === "bookmarks";
      for (const scope of scopes)
        scope.setAttribute("aria-pressed", String(scope === button));
      input.focus();
      schedule();
    };
  }
  input.addEventListener("compositionstart", () => {
    // Keep the last committed selection stable until the IME commits its text.
    composing = true;
    cancelPending();
  });
  input.addEventListener("input", (event) => {
    syncClear();
    if (!event.isComposing && !composing) schedule();
  });
  input.addEventListener("compositionend", () => {
    composing = false;
    schedule();
  });
  clearButton.onclick = () => {
    input.value = "";
    schedule();
    input.focus();
  };
  results.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || event.buttons !== 0 || composing) return;
    const { clientX: x, clientY: y } = event;
    // Keyboard scrolling can move another option under a stationary pointer.
    const previous = lastPointer;
    lastPointer = { x, y };
    if (previous && Math.hypot(x - previous.x, y - previous.y) <= 1) return;
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>('a[role="option"]');
    if (link && link !== active)
      activate(optionNodes.indexOf(link), { scroll: false });
  });
  results.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    const link = event.target instanceof Element && event.target.closest("a");
    if (!link) return;
    closeByNavigation = true;
    if (link.dataset.kind === "heading") {
      event.preventDefault();
      const heading = document.getElementById(
        decodeURIComponent(link.hash.slice(1)),
      );
      cancelContentFocus("search");
      invalidate();
      dialog.close();
      if (heading) {
        heading.tabIndex = -1;
        if (location.hash !== link.hash) location.hash = link.hash;
        else heading.scrollIntoView();
        heading.focus({ preventScroll: true });
      }
      return;
    }
    requestContentFocus("search");
  });
  // An aborted route load must not leave suppression on the current session.
  document.addEventListener("astro:before-preparation", (event) => {
    (event as Event & { signal?: AbortSignal }).signal?.addEventListener(
      "abort",
      () => {
        closeByNavigation = false;
      },
      { once: true },
    );
  });
  function dismiss() {
    closeByNavigation = false;
    cancelContentFocus("search");
    invalidate();
    dialog.close();
  }
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (!composing) dismiss();
  });
  dialog.addEventListener("keydown", (event) => {
    if (
      event.isComposing ||
      composing ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    )
      return;
    if (event.key === "Escape") {
      event.preventDefault();
      dismiss();
      return;
    }
    if (event.target !== input) return;
    if (!active) return;
    const index = optionNodes.indexOf(active);
    switch (event.key) {
      case "ArrowDown":
        activate(index + 1, { scroll: true });
        break;
      case "ArrowUp":
        activate(index - 1, { scroll: true });
        break;
      case "Home":
        activate(0, { scroll: true });
        break;
      case "End":
        activate(optionNodes.length - 1, { scroll: true });
        break;
      case "Enter":
        active.click();
        break;
      default:
        return;
    }
    event.preventDefault();
  });
  function show(invoker: HTMLElement = trigger) {
    document.querySelector<HTMLDialogElement>("#tree-drawer[open]")?.close();
    closeByNavigation = false;
    cancelContentFocus("search");
    syncClear();
    if (!dialog.open) {
      opener = invoker;
      dialog.showModal();
    }
    input.focus();
    input.select();
    schedule();
  }
  trigger.onclick = () => show(trigger);
  document.addEventListener(
    "click",
    (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const invoker = target.closest<HTMLElement>("[data-open-search]");
      if (!invoker) return;
      event.preventDefault();
      show(invoker);
    },
    { signal: bookmarkController.signal },
  );
  dialog.querySelector<HTMLButtonElement>(".close")!.onclick = dismiss;
  dialog.addEventListener("close", () => {
    // A queued close event can arrive after a synchronous reopen.
    if (dialog.open) return;
    composing = false;
    invalidate();
    const returnFocus = opener?.isConnected ? opener : trigger;
    opener = null;
    if (closeByNavigation) return;
    returnFocus.focus({ preventScroll: true });
  });
  document.addEventListener("astro:before-swap", () => {
    opener = null;
    invalidate();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (
      event.clientX < left ||
      event.clientX > right ||
      event.clientY < top ||
      event.clientY > bottom
    ) {
      dismiss();
    }
  });
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      show(trigger);
    }
  });
  document.addEventListener("localechange", refresh);
  refresh();
}
