import { site } from "../config/site";
import { currentLocale, translate } from "./i18n";
import {
  clearPosition,
  isBookmarked,
  onBookmarksChange,
  readPosition,
  recordRecent,
  savePosition,
  toggleBookmark,
} from "./reader-store";
import { validPostId } from "./storage";

// One pass keeps the braces and backslashes introduced by a replacement intact.
export function escapeBibTeX(text: string) {
  return text.replace(/[\\{}&%$#_~^]/g, (ch) => {
    switch (ch) {
      case "\\": return "\\textbackslash{}";
      case "~": return "\\textasciitilde{}";
      case "^": return "\\textasciicircum{}";
      default: return "\\" + ch;
    }
  });
}

export function citations(id: string, title: string, date: string, url: string) {
  const name = title.replace(/[\r\n]+/g, " ");
  return {
    plainText: [name, site.name, date, url].join(". "),
    bibtex: [
      "@misc{sevenzane-" + id.replaceAll("/", ":") + ",",
      "  title = {{" + escapeBibTeX(name) + "}},",
      "  organization = {" + escapeBibTeX(site.name) + "},",
      "  year = {" + date.slice(0, 4) + "},",
      "  date = {" + date + "},",
      "  url = {" + escapeBibTeX(url) + "}",
      "}",
    ].join("\n"),
  };
}

function bindToolbar(toolbar: HTMLElement, id: string, signal: AbortSignal) {
  const bookmark = toolbar.querySelector<HTMLButtonElement>("[data-bookmark]")!;
  const cite = toolbar.querySelector<HTMLButtonElement>("[data-cite]")!;
  const panel = toolbar.querySelector<HTMLElement>(".citation-panel")!;
  const manual = toolbar.querySelector<HTMLDialogElement>(".manual-copy")!;
  const textarea = manual.querySelector("textarea")!;
  const download = manual.querySelector("a")!;
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  const values = citations(
    id,
    panel.dataset.title!,
    panel.dataset.date!,
    canonical?.href ?? new URL(location.pathname, location.origin).href,
  );
  for (const format of ["plainText", "bibtex"] as const)
    panel.querySelector('[data-citation="' + format + '"]')!.textContent = values[format];

  function syncBookmark() {
    const saved = isBookmarked(id);
    bookmark.setAttribute("aria-pressed", String(saved));
    bookmark.querySelector("span")!.textContent = translate(currentLocale(), saved ? "saved" : "save");
  }
  syncBookmark();
  onBookmarksChange(syncBookmark, signal);
  document.addEventListener("localechange", syncBookmark, { signal });
  bookmark.onclick = () => toggleBookmark(id);
  toolbar.querySelector<HTMLButtonElement>("[data-print]")!.onclick = () => window.print();

  function setCite(open: boolean) {
    panel.hidden = !open;
    cite.setAttribute("aria-expanded", String(open));
  }
  cite.onclick = () => setCite(!!panel.hidden);
  toolbar.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || panel.hidden || manual.open) return;
    event.preventDefault();
    setCite(false);
    cite.focus();
  }, { signal });

  function manualLabel() {
    manual.querySelector("strong")!.textContent =
      translate(currentLocale(), textarea.hidden ? "sourceError" : "manualCopy");
  }
  document.addEventListener("localechange", manualLabel, { signal });
  manual.querySelector("button")!.onclick = () => manual.close();
  manual.onclose = () => { textarea.value = ""; };
  for (const button of toolbar.querySelectorAll<HTMLButtonElement>("[data-copy]")) {
    const format = button.dataset.copy as "markdown" | keyof typeof values;
    const markdown = format === "markdown";
    let timer = 0;
    const label = () => {
      button.dataset.state = timer ? "copied" : "idle";
      button.querySelector("[aria-live]")!.textContent = translate(
        currentLocale(),
        timer ? "copied" : markdown ? "copyMarkdown" : "copy",
      );
    };
    label();
    document.addEventListener("localechange", label, { signal });
    signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    button.onclick = async () => {
      if (button.hasAttribute("aria-busy")) return;
      button.setAttribute("aria-busy", "true");
      let text: string | undefined;
      try {
        if (markdown) {
          const response = await fetch(download.href, { signal });
          if (!response.ok) throw Error("Source unavailable");
          text = await response.text();
          if (signal.aborted) return;
        } else {
          text = values[format];
        }
        await navigator.clipboard.writeText(text);
        if (signal.aborted) return;
        clearTimeout(timer);
        timer = window.setTimeout(() => {
          timer = 0;
          label();
        }, 1800);
        label();
      } catch {
        if (signal.aborted) return;
        clearTimeout(timer);
        timer = 0;
        label();
        download.hidden = !markdown;
        textarea.hidden = text === undefined;
        textarea.value = text ?? "";
        manualLabel();
        manual.showModal();
        if (!textarea.hidden) {
          textarea.focus();
          textarea.select();
        }
      } finally {
        button.removeAttribute("aria-busy");
      }
    };
  }
  toolbar.hidden = false;
}

export function readingGeometry(article: HTMLElement) {
  const { top, height } = article.getBoundingClientRect();
  const distance = Math.max(0, height - innerHeight);
  const ratio = distance ? Math.min(1, Math.max(0, -top / distance)) : 0;
  return { top: scrollY + top, distance, ratio, position: Math.max(0, scrollY) };
}

export function initReaderActions(article: HTMLElement, signal: AbortSignal) {
  const id = article.dataset.postId;
  if (!validPostId(id)) return;
  const catalog: { id: string }[] = JSON.parse(
    document.getElementById("articles-catalog")!.textContent!,
  );
  recordRecent(id, new Set(catalog.map((item) => item.id)));
  bindToolbar(article.querySelector<HTMLElement>(".article-toolbar")!, id, signal);

  const banner = article.querySelector<HTMLElement>(".resume-banner")!;
  const saved = readPosition(id);
  const start = scrollY;
  if (saved && saved.ratio > 0.10 && saved.ratio < 0.92 && !location.hash) {
    const label = () => {
      banner.querySelector("span")!.textContent = translate(
        currentLocale(), "resumeReading", Math.round(saved.ratio * 100),
      );
    };
    label();
    document.addEventListener("localechange", label, { signal });
    banner.hidden = false;
    banner.querySelector<HTMLButtonElement>("[data-resume]")!.onclick = () => {
      banner.hidden = true;
      // Removing the prompt itself changes the distance.
      const { top, distance } = readingGeometry(article);
      window.scrollTo({
        top: top + saved.ratio * distance,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
    };
    banner.querySelector<HTMLButtonElement>("[data-dismiss]")!.onclick = () => {
      banner.hidden = true;
      clearPosition(id);
      schedule(readingGeometry(article));
    };
    window.addEventListener("hashchange", () => {
      if (location.hash) banner.hidden = true;
    }, { signal });
  }

  // Layout and initial progress frames alone must never replace a stored position.
  let last = start;
  let timer = 0;
  function persist({ ratio, position }: ReturnType<typeof readingGeometry>) {
    if (ratio >= 0.96) clearPosition(id!);
    else savePosition(id!, ratio, position);
  }
  function schedule(geometry: ReturnType<typeof readingGeometry>) {
    last = geometry.position;
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = 0;
      persist(geometry);
    }, 500);
  }
  function update(geometry: ReturnType<typeof readingGeometry>) {
    if (geometry.position === last) return;
    if (!banner.hidden) {
      if (!location.hash && Math.abs(geometry.position - start) < 64) return;
      banner.hidden = true;
      geometry = readingGeometry(article);
    }
    schedule(geometry);
  }
  function flush() {
    // A navigation may beat the next animation frame.
    const geometry = readingGeometry(article);
    update(geometry);
    if (!timer) return;
    clearTimeout(timer);
    timer = 0;
    persist(readingGeometry(article));
  }
  window.addEventListener("pagehide", flush, { signal });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flush();
  }, { signal });
  signal.addEventListener("abort", flush, { once: true });
  return update;
}
