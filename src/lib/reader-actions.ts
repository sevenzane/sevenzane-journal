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

export function readingOffset() {
  const mast = getComputedStyle(document.documentElement).getPropertyValue("--mast-h");
  return (parseFloat(mast) || 76) + 32;
}

// Measure at save and resume time so reflow never leaves stale section bounds.
function readingSection(article: HTMLElement, headingId?: string) {
  const headings = [...article.querySelectorAll<HTMLElement>(".prose :is(h2, h3)[id]")];
  const offset = readingOffset();
  const index = headingId === undefined
    ? headings.findLastIndex((heading) => heading.getBoundingClientRect().top <= offset)
    : headings.findIndex((heading) => heading.id === headingId);
  if (index < 0) return;
  const heading = headings[index];
  const top = heading.getBoundingClientRect().top;
  const bottom = headings[index + 1]?.getBoundingClientRect().top ??
    (article.querySelector<HTMLElement>(".prose") ?? article).getBoundingClientRect().bottom;
  const span = Math.max(1, bottom - top);
  return { heading, start: scrollY + top - offset, span };
}

function headingTitle(heading: HTMLElement) {
  const label = heading.getAttribute("aria-label")?.trim();
  if (label) return label;
  const clone = heading.cloneNode(true) as HTMLElement;
  clone.querySelector(".heading-anchor")?.remove();
  return clone.textContent?.trim();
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
  let last = start;
  let timer = 0;
  function cancelSave() {
    clearTimeout(timer);
    timer = 0;
  }
  if (saved && saved.ratio > 0.10 && saved.ratio < 0.92 && !location.hash) {
    const savedSection = () => saved.headingId ? readingSection(article, saved.headingId) : undefined;
    const message = banner.querySelector(":scope > span")!;
    const articleLang = article.querySelector(".prose")?.getAttribute("lang") || "en";
    const label = () => {
      const section = savedSection();
      const title = section && headingTitle(section.heading);
      const percent = Math.round(saved.ratio * 100);
      if (!title) {
        message.textContent = translate(currentLocale(), "resumeReading", percent);
        return;
      }
      const [before, after] = translate(currentLocale(), "resumeAtHeading", percent).split("{heading}");
      const heading = document.createElement("span");
      heading.lang = articleLang;
      heading.textContent = title;
      message.replaceChildren(before, heading, after);
    };
    label();
    document.addEventListener("localechange", label, { signal });
    banner.hidden = false;
    banner.querySelector<HTMLButtonElement>("[data-resume]")!.onclick = () => {
      cancelSave();
      banner.hidden = true;
      if (location.hash) return;
      // Removing the prompt itself changes both section and article bounds.
      const section = savedSection();
      const revision = article.dataset.articleRevision;
      const changed = revision && saved.articleRevision !== revision;
      const { top, distance } = readingGeometry(article);
      const target = section
        ? section.start + (changed ? 0 : saved.sectionOffset ?? 0) * section.span
        : top + saved.ratio * distance;
      const maxScroll = document.documentElement.scrollHeight - innerHeight;
      window.scrollTo({
        top: Math.max(0, Math.min(maxScroll, target)),
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
    };
    banner.querySelector<HTMLButtonElement>("[data-dismiss]")!.onclick = () => {
      cancelSave();
      banner.hidden = true;
      clearPosition(id);
      last = scrollY;
    };
    window.addEventListener("hashchange", () => {
      if (location.hash) banner.hidden = true;
    }, { signal });
  }

  // Layout and initial progress frames alone must never replace a stored position.
  function persist() {
    timer = 0;
    const { ratio, position } = readingGeometry(article);
    if (ratio >= 0.96) return clearPosition(id!);
    const section = readingSection(article);
    savePosition(id!, ratio, position, {
      headingId: section?.heading.id,
      sectionOffset: section && Math.max(0, Math.min(1, (scrollY - section.start) / section.span)),
      articleRevision: article.dataset.articleRevision,
    });
  }
  function update(geometry: ReturnType<typeof readingGeometry>) {
    if (geometry.position === last) return;
    if (!banner.hidden) {
      if (!location.hash && Math.abs(geometry.position - start) < 64) return;
      banner.hidden = true;
    }
    last = geometry.position;
    cancelSave();
    timer = window.setTimeout(persist, 500);
  }
  function flush() {
    // A navigation may beat the next animation frame.
    const geometry = readingGeometry(article);
    update(geometry);
    if (!timer) return;
    cancelSave();
    persist();
  }
  window.addEventListener("pagehide", flush, { signal });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flush();
  }, { signal });
  signal.addEventListener("abort", flush, { once: true });
  return update;
}
