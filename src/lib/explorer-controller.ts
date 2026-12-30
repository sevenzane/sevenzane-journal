import { onBookmarksChange, readBookmarks } from "./reader-store";
import { suggestions, type DiscoveryItem } from "./discovery";
import { setSelection } from "./dropdown";
import {
  DEFAULT_FILTER,
  hasActiveFilters,
  parseFilterParams,
  queryCatalog,
  toFilterSearch,
  type CatalogItem,
  type FilterState,
  type SortKey,
} from "./catalog";
import { currentLocale, translate } from "./i18n";

let mounted = false;
let pageController: AbortController | undefined;
let boundMain: HTMLElement | null = null;
const initialized = new WeakSet<HTMLElement>();
function initExplorers() {
  const main = document.getElementById("main-content");
  if (main === boundMain) return;
  pageController?.abort();
  boundMain = main;
  pageController = new AbortController();
  const signal = pageController.signal;
  const mountedPathname = location.pathname;
  const catalog: CatalogItem[] = JSON.parse(
    document.getElementById("articles-catalog")!.textContent!,
  );
  const taxonomy: DiscoveryItem[] = JSON.parse(
    document.getElementById("discovery-catalog")!.textContent!,
  );
  const explorers = document.querySelectorAll<HTMLElement>(
    "#main-content .article-explorer",
  );
  const countOfPages = explorers.length;
  for (const explorer of explorers) {
    if (initialized.has(explorer)) continue;
    initialized.add(explorer);
    const {
      lockedCategory: category,
      lockedSubcategory: subcategory,
      lockedTag: tag,
    } = explorer.dataset;
    const scope = { category, subcategory, tag };
    const filters = explorer.querySelector<HTMLElement>(".article-filters")!;
    const input = filters.querySelector("input")!;
    const sort = filters.querySelector<HTMLButtonElement>(".select-trigger")!;
    const count = filters.querySelector('[role="status"]')!;
    const clear = filters.querySelector<HTMLButtonElement>(".clear-filters")!;
    const empty = filters.querySelector<HTMLElement>(".no-matches")!;
    const suggested = empty.querySelector<HTMLElement>(".query-suggestions")!;
    const buttons = (key: string) =>
      Array.from(
        filters.querySelectorAll<HTMLButtonElement>("[data-" + key + "]"),
      );
    const bookmarked = filters.querySelector<HTMLButtonElement>("[data-bookmarked]")!;
    const categories = buttons("category");
    const subcategories = buttons("subcategory");
    const tags = buttons("tag");
    const tagsMore = filters.querySelector<HTMLButtonElement>(".tags-more");
    const hint = explorer.querySelector<HTMLElement>(".facet-hint");
    const list = explorer.querySelector<HTMLElement>(".article-list")!;
    const disclosure =
      filters.querySelector<HTMLDetailsElement>(".facet-disclosure");
    const badge = filters.querySelector<HTMLElement>(".badge");
    const chipRow = filters.querySelector<HTMLElement>(".active-chips")!;
    const compact = matchMedia("(max-width: 700px)");
    let touched = false;
    const rows = new Map(
      Array.from(
        list.querySelectorAll<HTMLElement>("[data-article-id]"),
        (row) => [row.dataset.articleId!, row],
      ),
    );

    const items = catalog.filter((item) => rows.has(item.id));
    const validCategories = new Set(
      categories.map((button) => button.dataset.category!),
    );
    const validSubcategories = new Set(
      subcategories.map((button) => button.dataset.subcategory!),
    );
    const validTags = new Set(tags.map((button) => button.dataset.tag!));
    let state = DEFAULT_FILTER;
    let shown = items.length;
    let tagsExpanded = false;
    let tagFrame = 0;
    const TAG_PREVIEW_LIMIT = 8;
    function renderCount() {
      count.textContent = translate(currentLocale(), "showing", shown).replace(
        "{total}",
        String(items.length),
      );
    }
    // Compact layouts collapse the facets, so the active ones stay readable
    // and removable from the chips beside the disclosure.
    function activeFilters() {
      const active: { kind: string; value: string; label: string }[] = [];
      const push = (kind: string, value: string) => {
        const pill = filters.querySelector<HTMLElement>(
          "[data-" + kind + '="' + value + '"]',
        );
        active.push({ kind, value, label: pill?.dataset.label || value });
      };
      if (state.category && !scope.category) push("category", state.category);
      if (state.subcategory && !scope.subcategory)
        push("subcategory", state.subcategory);
      for (const value of state.tags)
        if (value !== scope.tag) push("tag", value);
      if (state.bookmarked)
        active.push({ kind: "bookmarked", value: "1", label: translate(currentLocale(), "bookmarked") });
      return active;
    }
    function renderChips() {
      const active = activeFilters();
      chipRow.replaceChildren(
        ...active.map(({ kind, value, label }) => {
          const name = kind === "tag" ? "#" + label : label;
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = "chip";
          chip.setAttribute(
            "aria-label",
            translate(currentLocale(), "removeFilter", name),
          );
          const text = document.createElement("span");
          if (kind !== "bookmarked") text.lang = "en";
          else chip.dataset.removeBookmarkFilter = "";
          text.textContent = name;
          const mark = document.createElement("span");
          mark.setAttribute("aria-hidden", "true");
          mark.textContent = "×";
          chip.append(text, mark);
          chip.onclick = () => {
            if (kind === "bookmarked") {
              update({ ...state, bookmarked: false });
              (disclosure?.open ? bookmarked : input).focus();
              return;
            }
            update(
              kind === "category"
                ? { ...state, category: "" }
                : kind === "subcategory"
                  ? { ...state, subcategory: "" }
                  : { ...state, tags: state.tags.filter((t) => t !== value) },
            );
          };
          return chip;
        }),
      );
      chipRow.hidden = active.length === 0;
      if (badge) {
        badge.textContent = String(active.length);
        badge.hidden = active.length === 0;
      }
      return active.length;
    }
    function syncDisclosure(active: number) {
      if (!disclosure) return;
      // Wide layouts always show the facets; compact ones follow the active
      // filters until the reader takes over the disclosure.
      const open =
        !compact.matches || (touched ? disclosure.open : active > 0);
      if (disclosure.open !== open) disclosure.open = open;
    }
    function layoutTags() {
      if (!tagsMore) return;
      if (tags.length <= TAG_PREVIEW_LIMIT) {
        tagsMore.hidden = true;
        for (const button of tags) button.hidden = false;
        return;
      }
      let hidden = 0;
      tags.forEach((button, index) => {
        const selected = state.tags.includes(button.dataset.tag!);
        const hide = !tagsExpanded && index >= TAG_PREVIEW_LIMIT && !selected;
        button.hidden = hide;
        if (hide) hidden++;
      });
      tagsMore.hidden = hidden === 0 && !tagsExpanded;
      tagsMore.setAttribute("aria-expanded", String(tagsExpanded));
      if (tagsExpanded) {
        tagsMore.textContent = translate(currentLocale(), "fewerTags");
        tagsMore.removeAttribute("aria-label");
      } else {
        tagsMore.textContent = translate(currentLocale(), "moreTags", hidden);
        tagsMore.setAttribute(
          "aria-label",
          translate(currentLocale(), "moreTagsAria", hidden),
        );
      }
    }
    function render(next: FilterState) {
      state = next;
      bookmarked.setAttribute("aria-pressed", String(!!state.bookmarked));
      const saved = state.bookmarked ? new Set(readBookmarks()) : undefined;
      const matches = queryCatalog(items, state, saved);
      const visible = new Set(matches.map((item) => item.id));
      for (const [id, row] of rows) row.hidden = !visible.has(id);
      for (const item of matches) list.append(rows.get(item.id)!);
      shown = matches.length;
      renderCount();
      empty.hidden = shown !== 0;
      suggested.replaceChildren();
      if (!shown && state.query.trim()) {
        const candidates = queryCatalog(items, { ...state, query: "" }, saved);
        for (const label of suggestions(taxonomy, state.query, candidates)) {
          const button = document.createElement("button");
          button.type = "button";
          button.lang = "en";
          button.textContent = label;
          button.onclick = () => {
            update({ ...state, query: label });
            input.focus();
          };
          suggested.append(button);
        }
      }
      suggested.hidden = !suggested.childElementCount;
      if (input.value !== state.query) input.value = state.query;
      if (hint) {
        if (state.tags.length > 0) delete hint.dataset.visual;
        else hint.dataset.visual = "hidden";
      }
      setSelection(sort, state.sort);
      categories.forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.category === state.category),
        ),
      );
      subcategories.forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.subcategory === state.subcategory),
        ),
      );
      tags.forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(state.tags.includes(button.dataset.tag!)),
        ),
      );
      const search = toFilterSearch(state, scope);
      clear.disabled = !hasActiveFilters(state, scope);
      layoutTags();
      syncDisclosure(renderChips());
      return search;
    }
    // Single explorers keep the public query format. Multiple instances own separate keys.
    const prefix = countOfPages > 1 ? explorer.dataset.prefix + "." : "";
    const keys = ["q", "category", "subcategory", "tags", "bookmarked", "sort"];
    function update(next: FilterState, restoring = false) {
      // Keep typing and route normalization out of history, but allow Back
      // to undo a bookmark filter toggle, including Clear and chip removal.
      const push = !restoring && !!next.bookmarked !== !!state.bookmarked;
      const filters = new URLSearchParams(render(next));
      const params = new URLSearchParams(location.search);
      for (const key of keys) params.delete(prefix + key);
      for (const [key, value] of filters) params.set(prefix + key, value);
      const search = params.size
        ? "?" + params.toString().replaceAll("%2C", ",")
        : "";
      if (search !== location.search)
        history[push ? "pushState" : "replaceState"](
          history.state,
          "",
          location.pathname + search + location.hash,
        );
    }
    function restore() {
      const params = new URLSearchParams();
      for (const [key, value] of new URLSearchParams(location.search)) {
        if (key.startsWith(prefix))
          params.append(key.slice(prefix.length), value);
      }
      const next = parseFilterParams(
        params.toString(),
        validCategories,
        validTags,
        validSubcategories,
      );
      if (category || subcategory || tag) update(next, true);
      else render(next);
    }
    function reset() {
      update({ ...DEFAULT_FILTER, sort: state.sort });
      input.focus();
    }
    function applyQuery() {
      if (input.value !== state.query) update({ ...state, query: input.value });
    }
    input.addEventListener("input", (event) => {
      if (!event.isComposing) applyQuery();
    }, { signal });
    input.addEventListener("compositionend", applyQuery, { signal });
    sort.onchange = () => update({ ...state, sort: sort.value as SortKey });
    categories.forEach(
      (button) =>
        (button.onclick = () =>
          update({ ...state, category: button.dataset.category! })),
    );
    subcategories.forEach((button) => {
      button.onclick = () =>
        update({ ...state, subcategory: button.dataset.subcategory! });
    });
    tags.forEach((button) => {
      const tag = button.dataset.tag!;
      button.onclick = () =>
        update({
          ...state,
          tags: state.tags.includes(tag)
            ? state.tags.filter((t) => t !== tag)
            : [...state.tags, tag],
        });
    });
    bookmarked.onclick = () => update({ ...state, bookmarked: !state.bookmarked });
    onBookmarksChange(() => {
      if (state.bookmarked) render(state);
    }, signal);
    clear.onclick = reset;
    empty.querySelector<HTMLButtonElement>(".reset-filters")!.onclick = reset;
    disclosure
      ?.querySelector("summary")
      ?.addEventListener("click", () => (touched = true), { signal });
    tagsMore?.addEventListener("click", () => {
      tagsExpanded = !tagsExpanded;
      layoutTags();
    }, { signal });
    window.addEventListener("resize", () => {
      if (!tagFrame)
        tagFrame = requestAnimationFrame(() => {
          tagFrame = 0;
          layoutTags();
        });
    }, { signal });
    disclosure?.addEventListener("toggle", layoutTags, { signal });
    compact.addEventListener("change", () => {
      touched = false;
      syncDisclosure(activeFilters().length);
    }, { signal });
    document.addEventListener("localechange", () => {
      renderCount();
      renderChips();
      layoutTags();
    }, { signal });
    signal.addEventListener("abort", () => cancelAnimationFrame(tagFrame), { once: true });
    window.addEventListener("popstate", () => {
      // ClientRouter changes the URL before swapping out the old scoped explorer.
      if (location.pathname !== mountedPathname) return;
      restore();
    }, { signal });
    restore();
    filters.hidden = false;
  }
}

export function mountArticleExplorers() {
  if (mounted) return;
  mounted = true;
  initExplorers();
  document.addEventListener("astro:before-swap", () => {
    pageController?.abort();
    pageController = undefined;
    boundMain = null;
  });
  document.addEventListener("astro:after-swap", initExplorers);
  document.addEventListener("astro:page-load", initExplorers);
}
