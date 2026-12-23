import { DEFAULT_FILTER, filterCatalog, type CatalogItem } from "./catalog";
import { currentLocale, translate } from "./i18n";

const limit = 10;
type Hit = { url: string; excerpt: string; meta: { title: string } };
type SearchKey = "prompt" | "searching" | "found" | "empty" | "unavailable";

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

export function bindSearch() {
  const dialog = document.querySelector<HTMLDialogElement>("#site-search")!;
  const trigger = document.getElementById("open")!;
  const input = dialog.querySelector("input")!;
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
  function result(hit: Hit, index: number) {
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
    // Strip Pagefind highlights without interpreting article text as markup.
    excerpt.textContent = hit.excerpt.replace(/<\/?mark>/gi, "");
    link.append(excerpt);
    return link;
  }
  function schedule() {
    const request = ++version;
    clearTimeout(timer);
    active = undefined;
    input.removeAttribute("aria-activedescendant");
    results.replaceChildren();
    const query = input.value.trim();
    setStatus(query ? "searching" : "prompt");
    if (!query) return;
    timer = window.setTimeout(async () => {
      try {
        const { hits, total } = await search(query, catalog);
        if (request !== version) return;
        results.replaceChildren(...hits.map(result));
        setStatus(total ? "found" : "empty", total);
        activate(0);
      } catch {
        if (request === version) setStatus("unavailable");
      }
    }, 120);
  }
  input.addEventListener("input", (event) => {
    if (!event.isComposing) schedule();
  });
  input.addEventListener("compositionend", schedule);
  input.addEventListener("keydown", (event) => {
    if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey)
      return;
    if (event.key === "Escape") {
      event.preventDefault();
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
    dialog.showModal();
    input.focus();
    input.select();
  }
  trigger.onclick = show;
  dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () =>
    dialog.close();
  dialog.addEventListener("close", () =>
    trigger.focus({ preventScroll: true }),
  );
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (
      event.clientX < left ||
      event.clientX > right ||
      event.clientY < top ||
      event.clientY > bottom
    )
      dialog.close();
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
