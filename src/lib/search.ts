import { DEFAULT_FILTER, filterCatalog, type CatalogItem } from "./catalog";
import { currentLocale, translate } from "./i18n";
import {
  cancelContentFocus,
  requestContentFocus,
} from "./navfocus";

const limit = 10;
type Hit = {
  url: string;
  excerpt: string;
  content?: string;
  meta: { title: string };
};
type SearchKey = "prompt" | "searching" | "found" | "empty" | "unavailable";
type Segment = { text: string; mark: boolean };

// Keep the first match inside the two-line clamp with room to read around it.
const lead = 48;
const trail = 112;
const marks = /<mark>([\s\S]*?)<\/mark>/gi;
const textOf = (segments: Segment[]) =>
  segments.map((segment) => segment.text).join("");

// Pagefind marks its matches; everything else stays literal text.
function parseMarks(excerpt: string): Segment[] {
  const segments: Segment[] = [];
  let index = 0;
  for (const match of excerpt.matchAll(marks)) {
    const at = match.index!;
    if (at > index) segments.push({ text: excerpt.slice(index, at), mark: false });
    segments.push({ text: match[1], mark: true });
    index = at + match[0].length;
  }
  if (index < excerpt.length)
    segments.push({ text: excerpt.slice(index), mark: false });
  return segments;
}

function highlight(text: string, query: string): Segment[] {
  const tokens = [
    ...new Set(
      query
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
    ),
  ].map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!tokens.length) return [{ text, mark: false }];
  const pattern = new RegExp("(" + tokens.join("|") + ")", "gi");
  const segments: Segment[] = [];
  let index = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index!;
    if (at > index) segments.push({ text: text.slice(index, at), mark: false });
    segments.push({ text: match[0], mark: true });
    index = at + match[0].length;
  }
  if (index < text.length)
    segments.push({ text: text.slice(index), mark: false });
  return segments;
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

async function search(query: string, catalog: CatalogItem[]) {
  if (import.meta.env.DEV) {
    const matches = filterCatalog(catalog, { ...DEFAULT_FILTER, query });
    return {
      total: matches.length,
      hits: matches.slice(0, limit).map(({ url, description, title }) => ({
        url,
        excerpt: description,
        meta: { title },
      })),
    };
  }
  const path = "/pagefind/pagefind.js";
  const engine = await import(/* @vite-ignore */ path);
  const { results }: { results: { data(): Promise<Hit> }[] } =
    await engine.search(query);
  return {
    total: results.length,
    hits: await Promise.all(results.slice(0, limit).map((hit) => hit.data())),
  };
}

function articlePath(url: string) {
  return new URL(url, location.origin).pathname.replace(
    /\/(index\.html)?$/,
    "",
  );
}

let boundSearch: HTMLDialogElement | null = null;

export function bindSearch() {
  const dialog = document.querySelector<HTMLDialogElement>("#site-search")!;
  if (boundSearch === dialog) return;
  boundSearch = dialog;
  const trigger = document.getElementById("open")!;
  const input = dialog.querySelector("input")!;
  const clearButton = dialog.querySelector<HTMLButtonElement>(".search-clear")!;
  const status = dialog.querySelector("p")!;
  const results = dialog.querySelector<HTMLElement>("#results")!;
  const catalog: CatalogItem[] = JSON.parse(
    document.getElementById("articles-catalog")!.textContent!,
  );
  const articles = new Map(
    catalog.map((item) => [articlePath(item.url), item]),
  );
  let statusKey: SearchKey = "prompt";
  let count = 0;
  let active: HTMLAnchorElement | undefined;
  let timer: number;
  let version = 0;
  let closeByNavigation = false;

  function syncClear() {
    clearButton.hidden = !input.value;
  }

  function refresh() {
    const locale = currentLocale();
    status.textContent = translate(locale, statusKey, count);
    for (const time of results.querySelectorAll<HTMLElement>("[data-minutes]"))
      time.textContent = translate(locale, "reading", time.dataset.minutes);
  }
  function setStatus(key: SearchKey, total = 0) {
    statusKey = key;
    count = total;
    refresh();
  }
  function activate(index: number) {
    const next = results.children[index] as HTMLAnchorElement | undefined;
    if (!next) return;
    active?.classList.remove("active");
    active?.setAttribute("aria-selected", "false");
    active = next;
    active.classList.add("active");
    active.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", active.id);
    active.scrollIntoView({ block: "nearest", behavior: "instant" });
  }
  function result(hit: Hit, index: number, query: string, ranges: Range[]) {
    const link = document.createElement("a");
    link.id = "search-hit-" + index;
    link.tabIndex = -1;
    link.setAttribute("role", "option");
    link.setAttribute("aria-selected", "false");
    const item = articles.get(articlePath(hit.url));
    link.href = item?.url ?? hit.url;
    const title = document.createElement("strong");
    title.lang = "en";
    title.textContent = hit.meta.title;
    link.append(title);
    if (item) {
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
  function schedule() {
    const request = ++version;
    syncClear();
    clearTimeout(timer);
    active = undefined;
    input.removeAttribute("aria-activedescendant");
    CSS.highlights?.delete("search-match");
    results.replaceChildren();
    const query = input.value.trim();
    setStatus(query ? "searching" : "prompt");
    if (!query) return;
    timer = window.setTimeout(async () => {
      try {
        const { hits, total } = await search(query, catalog);
        if (request !== version) return;
        const ranges: Range[] = [];
        results.replaceChildren(
          ...hits.map((hit, index) => result(hit, index, query, ranges)),
        );
        if (ranges.length)
          CSS.highlights.set("search-match", new Highlight(...ranges));
        setStatus(total ? "found" : "empty", total);
        activate(0);
      } catch {
        if (request === version) setStatus("unavailable");
      }
    }, 120);
  }
  input.addEventListener("input", (event) => {
    syncClear();
    if (!event.isComposing) schedule();
  });
  input.addEventListener("compositionend", schedule);
  clearButton.onclick = () => {
    input.value = "";
    schedule();
    syncClear();
    input.focus();
  };
  results.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.target;
    if (target instanceof Element && target.closest("a")) {
      closeByNavigation = true;
      requestContentFocus("search");
    }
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
  input.addEventListener("keydown", (event) => {
    if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey)
      return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeByNavigation = false;
      cancelContentFocus("search");
      dialog.close();
      return;
    }
    if (!active) return;
    const index = Array.prototype.indexOf.call(results.children, active);
    switch (event.key) {
      case "ArrowDown":
        activate(index + 1);
        break;
      case "ArrowUp":
        activate(index - 1);
        break;
      case "Home":
        activate(0);
        break;
      case "End":
        activate(results.childElementCount - 1);
        break;
      case "Enter":
        active.click();
        break;
      default:
        return;
    }
    event.preventDefault();
  });
  function show() {
    document.querySelector<HTMLDialogElement>("#tree-drawer[open]")?.close();
    closeByNavigation = false;
    cancelContentFocus("search");
    syncClear();
    dialog.showModal();
    input.focus();
    input.select();
  }
  trigger.onclick = show;
  dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () => {
    closeByNavigation = false;
    cancelContentFocus("search");
    dialog.close();
  };
  dialog.addEventListener("close", () => {
    if (dialog.open || closeByNavigation) return;
    trigger.focus({ preventScroll: true });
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
      closeByNavigation = false;
      cancelContentFocus("search");
      dialog.close();
    }
  });
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      show();
    }
  });
  document.addEventListener("localechange", refresh);
  refresh();
}
