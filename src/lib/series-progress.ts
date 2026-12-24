import { currentLocale, translate } from "./i18n";
import {
  onSeriesProgressChange,
  readSeriesProgress,
  setChapterCompleted,
} from "./reader-store";
import { validSeriesId } from "./storage";

export interface SeriesProgress {
  completed: number;
  total: number;
  percent: number;
  nextChapterId: string | undefined;
  mode: "start" | "continue" | "review";
}

// Progress only counts chapters that are in the current series, in chapter
// order. Stored IDs for drafts, removed chapters or other series are ignored.
export function computeSeriesProgress(
  chapters: readonly (string | { readonly id: string })[],
  savedIds: readonly string[] = [],
): SeriesProgress {
  const chapterIds = chapters.map((chapter) =>
    typeof chapter === "string" ? chapter : chapter.id,
  );
  const current = new Set(chapterIds);
  const completedSet = new Set(savedIds.filter((id) => current.has(id)));
  const completed = completedSet.size;
  const total = chapterIds.length;
  const next =
    chapterIds.find((id) => !completedSet.has(id)) ?? chapterIds[0];
  return {
    completed,
    total,
    percent: total ? Math.round((completed / total) * 100) : 0,
    nextChapterId: next,
    mode: completed === 0 ? "start" : completed >= total ? "review" : "continue",
  };
}

interface ChapterLink {
  id: string;
  url: string;
}

const chapterCache = new WeakMap<HTMLElement, ChapterLink[]>();

function chaptersFor(scope: HTMLElement): ChapterLink[] {
  const cached = chapterCache.get(scope);
  if (cached) return cached;
  let chapters: ChapterLink[] = [];
  try {
    const parsed: unknown = JSON.parse(scope.dataset.chapters || "[]");
    if (Array.isArray(parsed)) {
      chapters = parsed.filter(
        (item): item is ChapterLink =>
          !!item &&
          typeof item === "object" &&
          typeof (item as ChapterLink).id === "string" &&
          typeof (item as ChapterLink).url === "string",
      );
    }
  } catch {
    chapters = [];
  }
  chapterCache.set(scope, chapters);
  return chapters;
}

function syncScope(scope: HTMLElement) {
  const seriesId = scope.dataset.seriesId ?? "";
  if (!validSeriesId(seriesId)) return;
  const chapters = chaptersFor(scope);
  const chapterIds = chapters.map((chapter) => chapter.id);
  const saved = readSeriesProgress(seriesId);
  const progress = computeSeriesProgress(chapterIds, saved);
  const locale = currentLocale();
  const summary = translate(
    locale,
    "seriesProgressOf",
    progress.completed,
  ).replace("{total}", String(progress.total));

  scope.dataset.progressMode = progress.mode;
  scope.dataset.completedCount = String(progress.completed);

  const progressbar = scope.querySelector<HTMLElement>(
    "[data-series-progressbar]",
  );
  if (progressbar) {
    progressbar.setAttribute("aria-valuenow", String(progress.percent));
    progressbar.setAttribute("aria-valuetext", summary);
  }
  const fill = scope.querySelector<HTMLElement>("[data-series-progress-fill]");
  if (fill) fill.style.width = progress.percent + "%";
  const label = scope.querySelector<HTMLElement>(
    "[data-series-progress-label]",
  );
  if (label) label.textContent = summary;

  const cta = scope.querySelector<HTMLAnchorElement>("[data-series-cta]");
  if (cta) {
    const target = chapters.find(
      (chapter) => chapter.id === progress.nextChapterId,
    );
    if (target) cta.href = target.url;
    else if (scope.dataset.seriesPath) cta.href = scope.dataset.seriesPath;
    cta.dataset.mode = progress.mode;
    const ctaLabel = cta.querySelector<HTMLElement>(
      "[data-series-cta-label]",
    );
    if (ctaLabel) {
      const key =
        progress.mode === "start"
          ? "startSeries"
          : progress.mode === "continue"
            ? "continueSeries"
            : "reviewSeries";
      ctaLabel.dataset.zh = translate("zh-CN", key);
      ctaLabel.textContent = translate(locale, key);
    }
  }

  const completedSet = new Set(saved);
  for (const input of scope.querySelectorAll<HTMLInputElement>(
    "input[data-chapter-complete]",
  )) {
    const id = input.dataset.chapterComplete ?? "";
    input.checked = chapterIds.includes(id) && completedSet.has(id);
    input
      .closest<HTMLElement>("[data-chapter-row]")
      ?.setAttribute("data-completed", String(input.checked));
  }
}

function bindScopes(root: ParentNode, signal: AbortSignal) {
  const scopes = Array.from(
    root.querySelectorAll<HTMLElement>("[data-series-scope]"),
  );
  if (!scopes.length) return;
  const sync = () => scopes.forEach(syncScope);
  for (const scope of scopes) {
    for (const input of scope.querySelectorAll<HTMLInputElement>(
      "input[data-chapter-complete]",
    )) {
      input.addEventListener(
        "change",
        () => {
          setChapterCompleted(
            scope.dataset.seriesId ?? "",
            input.dataset.chapterComplete ?? "",
            input.checked,
            chaptersFor(scope).map((chapter) => chapter.id),
          );
        },
        { signal },
      );
    }
  }
  onSeriesProgressChange(sync, signal);
  document.addEventListener("localechange", sync, { signal });
  window.addEventListener("pageshow", sync, { signal });
  sync();
}

let mounted = false;
let pageController: AbortController | undefined;
let boundMain: HTMLElement | null = null;

// Bind both /series/ cards and the /series/[slug]/ chapter list, including
// across ClientRouter swaps. Safe to call from every page that renders them.
export function mountSeriesProgress() {
  if (mounted) return;
  mounted = true;
  const init = () => {
    const main = document.getElementById("main-content");
    if (main === boundMain) return;
    pageController?.abort();
    boundMain = main;
    pageController = new AbortController();
    bindScopes(document, pageController.signal);
  };
  document.addEventListener("astro:before-swap", () => {
    pageController?.abort();
    pageController = undefined;
    boundMain = null;
  });
  document.addEventListener("astro:after-swap", init);
  document.addEventListener("astro:page-load", init);
  init();
}
