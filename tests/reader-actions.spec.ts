import { expect, test, type Page } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import { sep } from "node:path";
import { parse } from "yaml";
import { citations, escapeBibTeX } from "../src/lib/reader-actions";
import type { ReadingPosition } from "../src/lib/reader-store";
import { DEFAULT_FILTER, hasActiveFilters, parseFilterParams, toFilterSearch } from "../src/lib/catalog";

const id = "reliable-agents";
const article = "/articles/reliable-agents/";
const bookmarks = "sz:bookmarks:v1";
const recent = "sz:recent:v1";
const positions = "sz:reading-positions:v1";
const stored = (page: Page, key: string) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), key);
const rows = (page: Page) => page.locator(".article-list [data-article-id]:visible");

async function switchLanguage(page: Page) {
  const trigger = page.locator(".mast .language");
  const current = await page.locator("html").getAttribute("lang");
  await trigger.click();
  await page
    .locator(
      `#language-options [role="option"][data-value="${
        current === "zh-CN" ? "en" : "zh-CN"
      }"]`,
    )
    .click();
}

const headingId = "give-uncertainty-a-type";
const articleRevision = "2026-12-19";

async function seedPosition(
  page: Page, ratio = 0.47,
  anchor?: Pick<ReadingPosition, "headingId" | "sectionOffset" | "articleRevision">,
) {
  await page.addInitScript(({ key, id, ratio, anchor }) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(key, JSON.stringify({
      [id]: { ratio, position: 17, updatedAt: 123, ...anchor },
    }));
  }, { key: positions, id, ratio, anchor });
}

function sectionMetrics(page: Page) {
  return page.evaluate((headingId) => {
    const top = document.getElementById(headingId)!.getBoundingClientRect().top;
    const end = document.getElementById("recover-without-duplicating-work")!.getBoundingClientRect().top;
    const offset = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--mast-h")) + 32;
    const { top: articleTop, height } = document.querySelector(".reader article")!.getBoundingClientRect();
    return { start: scrollY + top - offset, span: end - top, y: scrollY, ratio: -articleTop / (height - innerHeight) };
  }, headingId);
}

async function openFilters(page: Page) {
  const disclosure = page.locator(".facet-disclosure");
  // ClientRouter inserts the closed disclosure before the explorer applies the viewport state.
  await expect(disclosure).toBeVisible();
  if (!(await disclosure.evaluate((el: HTMLDetailsElement) => el.open)))
    await disclosure.locator("summary").click();
}

test("bookmark state is opt-in and round-trips without changing sort", () => {
  expect(hasActiveFilters({ ...DEFAULT_FILTER, sort: "reading" })).toBe(false);
  expect(parseFilterParams("?bookmarked=0").bookmarked).toBe(false);
  const state = parseFilterParams("?bookmarked=1&sort=reading");
  expect(hasActiveFilters(state)).toBe(true);
  expect(toFilterSearch(state)).toBe("?bookmarked=1&sort=reading");
});

test("reader stores bound IDs, strip metadata and retain the newest positions", async ({ page }) => {
  // The production catalog only contains four IDs. Exercise the larger limits
  // against the same module served by the development test server.
  await page.goto("http://127.0.0.1:4438/articles/");
  const result = await page.evaluate(async (path) => {
    const store: typeof import("../src/lib/reader-store") = await import(path);
    const ids = Array.from({ length: 205 }, (_, i) => "p-" + i);
    ids.slice(0, 8).forEach((id) => store.recordRecent(id));
    store.recordRecent("p-3");
    store.recordRecent("../bad");
    store.setBookmarks(["../bad", "p-0", ...ids]);
    const positions = Object.fromEntries(ids.slice(0, 51).reverse().map((id, i) =>
      [id, { ratio: 0.5, position: 40, updatedAt: i, title: "private" }]));
    localStorage.setItem("sz:reading-positions:v1", JSON.stringify({
      ...positions,
      broken: { ratio: 1.2, position: 50, updatedAt: 100 },
      negative: { ratio: 0.3, position: -1, updatedAt: 100 },
      old: { ratio: 0.3, position: 1, updatedAt: -1 },
    }));
    store.savePosition("p-0", NaN, 0);
    store.savePosition("p-0", 0.1, Infinity);
    store.savePosition("new", 0.2, 41);
    return {
      recent: store.readRecent(),
      bookmarks: store.readBookmarks(),
      positions: JSON.parse(localStorage.getItem("sz:reading-positions:v1")!),
    };
  }, "/src/lib/reader-store.ts");
  expect(result.recent).toEqual(["p-3", "p-7", "p-6", "p-5", "p-4", "p-2"]);
  expect(result.bookmarks).toEqual(Array.from({ length: 200 }, (_, i) => "p-" + i));
  expect(Object.keys(result.positions)).toHaveLength(50);
  expect(result.positions["p-0"]).toEqual({ ratio: 0.5, position: 40, updatedAt: 50 });
  expect(result.positions["p-48"]).toBeDefined();
  expect(result.positions["p-49"]).toBeUndefined();
  expect(result.positions.new.ratio).toBe(0.2);
});

test("position anchors are independently bounded and legacy records keep exactly three keys", async ({ page }) => {
  await page.goto("http://127.0.0.1:4438/articles/");
  const records = await page.evaluate(async (path) => {
    const store: typeof import("../src/lib/reader-store") = await import(path);
    const malformed = [
      ["", -0.01, ""], ["a\nb", 1.1, "1\u0000"], ["x".repeat(161), NaN, "a".repeat(65)],
      [123, Infinity, false], [null, "0.5", {}],
    ];
    store.savePosition("legacy", 0.4, 10);
    malformed.forEach(([headingId, sectionOffset, articleRevision], i) =>
      store.savePosition("invalid-" + i, 0.4, 10, { headingId, sectionOffset, articleRevision } as ReadingPosition));
    store.savePosition("valid", 0.4, 10, {
      headingId: "x".repeat(160), sectionOffset: 1, articleRevision: "y".repeat(64),
    });
    store.savePosition("partial", 0.4, 10, { headingId: "\t", sectionOffset: 0, articleRevision: "rev" });
    return {
      keys: ["legacy", ...malformed.map((_, i) => "invalid-" + i)].map((id) =>
        Object.keys(store.readPosition(id)!).sort()),
      valid: store.readPosition("valid"),
      partial: store.readPosition("partial"),
    };
  }, "/src/lib/reader-store.ts");
  for (const keys of records.keys) expect(keys).toEqual(["position", "ratio", "updatedAt"]);
  expect(records.valid).toMatchObject({ headingId: "x".repeat(160), sectionOffset: 1, articleRevision: "y".repeat(64) });
  expect(records.partial).toEqual({ ratio: 0.4, position: 10, updatedAt: expect.any(Number), sectionOffset: 0, articleRevision: "rev" });
});

test("visits and bookmark results only surface current published articles", async ({ page }) => {
  await page.goto("/articles/");
  await page.evaluate(({ recent, bookmarks }) => {
    for (const key of [recent, bookmarks])
      localStorage.setItem(key, JSON.stringify(["gone", "speculative-decoding", "../bad", "llm-inference"]));
  }, { recent, bookmarks });
  await page.goto(article);
  expect(await stored(page, recent)).toEqual([id, "llm-inference"]);
  await page.goto("/articles/gradient-descent/");
  await page.locator(".chapters [rel=next]").click();
  await page.locator(".chapters [rel=prev]").click();
  await expect(page.locator('[data-post-id="gradient-descent"] .article-toolbar')).toBeVisible();
  expect(await stored(page, recent)).toEqual(["gradient-descent", "training-dynamics", id, "llm-inference"]);
  await page.goto("/articles/?bookmarked=1");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toHaveAttribute("data-article-id", "llm-inference");
});

for (const failure of ["corrupt", "oversized", "blocked", "quota"]) {
  test(failure + " storage still allows saving and filtering in this tab", async ({ page }) => {
    await page.addInitScript(({ failure, bookmarks, recent, positions }) => {
      for (const key of [bookmarks, recent, positions]) {
        localStorage.setItem(key, failure === "oversized"
          ? JSON.stringify(["reliable-agents", "a".repeat(66000)]) : "{");
      }
      if (failure === "blocked") {
        Object.defineProperty(window, "localStorage", {
          get() { throw new DOMException("Blocked", "SecurityError"); },
        });
      } else if (failure === "quota") {
        Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
      }
    }, { failure, bookmarks, recent, positions });
    await page.goto(article);
    const save = page.locator("[data-bookmark]");
    await expect(save).toHaveAttribute("aria-pressed", "false");
    await save.click();
    await expect(save).toHaveText("Saved");
    await page.locator('.breadcrumb a[href="/articles/"]').click();
    await openFilters(page);
    await page.locator("[data-bookmarked]").click();
    await expect(page).toHaveURL(/\/articles\/\?bookmarked=1$/);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toHaveAttribute("data-article-id", id);
  });
}

test("bookmarks survive locale, reload and swaps and update other tabs", async ({ page, context }) => {
  await page.goto(article);
  const save = page.locator("[data-bookmark]");
  await save.click();
  await switchLanguage(page);
  await expect(save).toHaveText("已收藏");
  await page.reload();
  await expect(save).toHaveAttribute("aria-pressed", "true");
  await expect(save).toHaveText("已收藏");
  await page.locator('.breadcrumb a[href="/articles/"]').click();
  await page.locator('.article-list a[href="' + article + '"]').click();
  await expect(save).toHaveText("已收藏");
  const other = await context.newPage();
  await other.goto("/articles/?bookmarked=1");
  await expect(rows(other)).toHaveCount(1);
  await save.click();
  await expect(rows(other)).toHaveCount(0);
  await other.evaluate(({ key, id }) => localStorage.setItem(key, JSON.stringify([id])), { key: bookmarks, id });
  await expect(save).toHaveText("已收藏");
  await other.close();
});

test("bookmark chip, Clear, Reset and history preserve unrelated URL state", async ({ page }) => {
  await page.goto("/articles/?ref=feed&sort=oldest#main-content");
  await openFilters(page);
  const filter = page.locator("[data-bookmarked]");
  const chip = page.locator("[data-remove-bookmark-filter]");
  const active = /\/articles\/\?ref=feed&bookmarked=1&sort=oldest#main-content$/;
  const cleared = /\/articles\/\?ref=feed&sort=oldest#main-content$/;
  await filter.click();
  await expect(page).toHaveURL(active);
  await expect(chip).toBeVisible();
  await page.reload();
  await expect(filter).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".no-matches")).toBeVisible();
  await chip.click();
  await expect(page).toHaveURL(cleared);
  await page.goBack();
  await expect(page).toHaveURL(active);
  await expect(chip).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(cleared);
  await expect(rows(page)).toHaveCount(4);
  for (const button of [".clear-filters", ".reset-filters"]) {
    await openFilters(page);
    await filter.click();
    await page.locator(button).click();
    await expect(page).toHaveURL(cleared);
    await expect(filter).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("#article-sort")).toHaveAttribute("value", "oldest");
    await expect(page.locator(".clear-filters")).toBeDisabled();
  }
});

test("resume waits through layout changes and seeks against live geometry", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await seedPosition(page);
  await page.goto(article);
  const banner = page.locator(".resume-banner");
  await expect(banner).toContainText("47%");
  const height = () => page.locator(".reader article").evaluate((el) => el.getBoundingClientRect().height);
  const initial = await height();
  await page.locator("#reading-toggle").click();
  await page.locator('[data-mode-width="narrow"]').click();
  await page.locator("#fontScale").press("End");
  await page.keyboard.press("Escape");
  await expect.poll(height).toBeGreaterThan(initial);
  await page.waitForTimeout(650);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  expect((await stored(page, positions))[id]).toEqual({ ratio: 0.47, position: 17, updatedAt: 123 });
  await page.locator("[data-resume]").click();
  await expect(banner).toBeHidden();
  await expect.poll(() => page.locator(".reader article").evaluate((el) => {
    const { top, height } = el.getBoundingClientRect();
    return Math.abs(-top / (height - innerHeight) - 0.47);
  })).toBeLessThan(0.005);
  await expect.poll(async () => (await stored(page, positions))[id]?.position).toBeGreaterThan(100);
});

test("resume retains the section fraction after changing font size and reading width", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(article);
  await expect(page.locator(".reader article")).toHaveAttribute("data-article-revision", articleRevision);
  await page.evaluate(() => document.fonts.ready);
  const before = await sectionMetrics(page);
  await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), before.start + 0.35 * before.span);
  await expect.poll(async () => (await stored(page, positions))?.[id]?.headingId).toBe(headingId);
  const saved = (await stored(page, positions))[id];
  expect(saved.sectionOffset).toBeCloseTo(0.35, 2);
  expect(saved.articleRevision).toBe(articleRevision);
  await page.goto("/");
  await page.goto(article);
  const label = page.locator(".resume-banner > span");
  const percent = Math.round(saved.ratio * 100);
  await expect(label).toHaveText("Resume reading at “Give uncertainty a type” (" + percent + "%)?");
  const authoredHeading = label.locator(':scope > span[lang="en"]');
  await expect(authoredHeading).toHaveText("Give uncertainty a type");
  await switchLanguage(page);
  await expect(label).toHaveText("继续阅读至“Give uncertainty a type”（" + percent + "%）？");
  await expect(authoredHeading).toHaveText("Give uncertainty a type");
  await page.locator("#reading-toggle").click();
  await page.locator('[data-mode-width="narrow"]').click();
  await page.locator("#fontScale").press("End");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sectionMetrics(page)).span).toBeGreaterThan(before.span);
  await page.locator("[data-resume]").click();
  const after = await sectionMetrics(page);
  expect(Math.abs(after.y - after.start - saved.sectionOffset * after.span)).toBeLessThan(1);
  expect(Math.abs(after.ratio - saved.ratio)).toBeGreaterThan(0.005);
});

for (const revision of ["2026-12-16", undefined]) {
  test("resume ignores an unverified offset when the saved revision is " + (revision ?? "missing"), async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await seedPosition(page, 0.3, { headingId, sectionOffset: 0.7, articleRevision: revision });
    await page.goto(article);
    await expect(page.locator(".resume-banner > span")).toContainText("Give uncertainty a type");
    await page.locator("[data-resume]").click();
    const { start, y } = await sectionMetrics(page);
    expect(Math.abs(y - start)).toBeLessThan(1);
  });
}

test("the final section ends at the bottom of the prose when resuming and saving", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const finalId = "test-the-failure-boundary";
  await seedPosition(page, 0.7, { headingId: finalId, sectionOffset: 0.4, articleRevision });
  await page.goto(article);
  // Leave enough scroll room to reach the final heading without clamping.
  await page.locator("section.related").evaluate((el) => { el.style.minHeight = "1200px"; });
  await page.locator("[data-resume]").click();
  const delta = await page.evaluate((finalId) => {
    const top = document.getElementById(finalId)!.getBoundingClientRect().top;
    const bottom = document.querySelector(".prose")!.getBoundingClientRect().bottom;
    const offset = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--mast-h")) + 32;
    window.dispatchEvent(new Event("pagehide"));
    return top + 0.4 * (bottom - top) - offset;
  }, finalId);
  expect(Math.abs(delta)).toBeLessThan(1);
  const saved = (await stored(page, positions))[id];
  expect(saved.headingId).toBe(finalId);
  expect(saved.sectionOffset).toBeCloseTo(0.4, 2);
  expect(saved.position).toBeGreaterThan(17);
});

for (const revision of [articleRevision, "2026-12-16"]) {
  test("a missing heading falls back to live ratio for revision " + revision, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await seedPosition(page, 0.47, { headingId: "removed-heading", sectionOffset: 0.5, articleRevision: revision });
    await page.goto(article);
    const label = page.locator(".resume-banner > span");
    await expect(label).toHaveText("Resume reading at 47%?");
    await switchLanguage(page);
    await expect(label).toHaveText("继续上次的阅读进度（47%）？");
    await page.locator("[data-resume]").click();
    expect((await sectionMetrics(page)).ratio).toBeCloseTo(0.47, 3);
  });
}

test("a hash on arrival or added while the resume banner is open wins over a saved heading", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await seedPosition(page, 0.47, { headingId, sectionOffset: 0.4, articleRevision });
  await page.goto(article);
  const banner = page.locator(".resume-banner");
  await expect(banner).toBeVisible();
  await page.evaluate(() => { location.hash = "unresolved-fragment"; });
  await expect(banner).toBeHidden();
  await page.goto("/");
  await page.goto(article + "#budget-for-the-next-decision");
  await expect(page.locator(".article-toolbar")).toBeVisible();
  await expect(banner).toBeHidden();
  await expect(page.locator("#budget-for-the-next-decision")).toBeInViewport();
});

for (const action of ["resume", "dismiss"]) {
  test(action + " cancels a queued scroll save before it can overwrite the decision", async ({ page }) => {
    await seedPosition(page, 0.47, { headingId, sectionOffset: 0.4, articleRevision });
    await page.goto(article);
    await expect(page.locator(".resume-banner")).toBeVisible();
    const original = (await stored(page, positions))[id];
    await page.evaluate(async (action) => {
      // A scroll frame can hide the prompt just before its queued click runs.
      window.scrollTo({ top: 200, behavior: "instant" });
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      if (!document.querySelector<HTMLElement>(".resume-banner")!.hidden) throw Error("Scroll did not take over");
      // Hold the scroll animation so it cannot schedule a replacement save.
      window.scrollTo = () => {};
      document.querySelector<HTMLButtonElement>("[data-" + action + "]")!.click();
    }, action);
    await page.waitForTimeout(650);
    expect((await stored(page, positions))[id]).toEqual(action === "resume" ? original : undefined);
  });
}

test("dismissal releases saving, scroll takes over and completion clears progress", async ({ page }) => {
  await seedPosition(page);
  await page.goto(article);
  await page.locator("[data-dismiss]").click();
  await expect(page.locator(".resume-banner")).toBeHidden();
  expect((await stored(page, positions))[id]?.ratio ?? 0).toBe(0);
  await page.evaluate(() => {
    window.scrollTo({ top: 450, behavior: "instant" });
    window.dispatchEvent(new Event("pagehide"));
  });
  expect((await stored(page, positions))[id].position).toBe(450);
  await page.goto("/");
  await page.goto(article);
  await expect(page.locator(".resume-banner")).toBeVisible();
  await page.evaluate(() => {
    window.scrollTo({ top: 350, behavior: "instant" });
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Reflect.deleteProperty(document, "hidden");
  });
  await expect(page.locator(".resume-banner")).toBeHidden();
  expect((await stored(page, positions))[id].position).toBe(350);
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await expect.poll(async () => (await stored(page, positions))[id]).toBeUndefined();
});

test("navigation flushes a pending position before the debounce expires", async ({ page }) => {
  await page.goto(article);
  await page.evaluate(() => {
    window.scrollTo({ top: 510, behavior: "instant" });
    document.querySelector<HTMLAnchorElement>('.breadcrumb a[href="/articles/"]')!.click();
  });
  await expect(page.locator("#article-filters")).toBeVisible();
  expect((await stored(page, positions))[id].position).toBe(510);
});

test("resume respects both open boundaries and explicit fragments", async ({ page }) => {
  await page.goto("/articles/");
  for (const ratio of [0.1, 0.92, 0.96, 0.5]) {
    await page.evaluate(({ key, id, ratio }) => {
      localStorage.setItem(key, JSON.stringify({ [id]: { ratio, position: 123, updatedAt: 1 } }));
    }, { key: positions, id, ratio });
    await page.goto(article + (ratio === 0.5 ? "#give-uncertainty-a-type" : ""));
    await expect(page.locator(".article-toolbar")).toBeVisible();
    await expect(page.locator(".resume-banner")).toBeHidden();
    await page.goto("/articles/");
  }
});

test("published source exports match the authored bodies and omit drafts", async ({ request }) => {
  const dir = "src/content/articles/";
  for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    if (!/\.mdx?$/.test(file)) continue;
    const source = readFileSync(dir + file, "utf8");
    const frontmatter = source.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m);
    expect(frontmatter?.index, file).toBe(0);
    const { draft, title } = parse(frontmatter![1]);
    const body = source.slice(frontmatter![0].length);
    const path = "/articles/" + file.split(sep).join("/").replace(/\.mdx?$/, ".md");
    const response = await request.get(path);
    if (draft === true) {
      expect(response.status(), path).toBe(404);
      continue;
    }
    expect(response.status(), path).toBe(200);
    expect(await response.text()).toBe("# " + title + "\n\n" + body.trim());
  }
  expect((await request.get("/articles/speculative-decoding.md")).status()).toBe(404);
});

test("citation escaping is single-pass and nested keys stay distinct", () => {
  expect(escapeBibTeX("\\{}&%$#_~^")).toBe(
    "\\textbackslash{}\\{\\}\\&\\%\\$\\#\\_\\textasciitilde{}\\textasciicircum{}",
  );
  const { bibtex } = citations("notes/one", "{A&B} 50%", "2026-01-02", "https://example.org/a_b#p");
  expect(bibtex).toContain("@misc{sevenzane-notes:one,");
  expect(bibtex).toContain("title = {{\\{A\\&B\\} 50\\%}}");
  expect(bibtex).toContain("url = {https://example.org/a\\_b\\#p}");
});

test("Markdown and both citations copy independently from canonical metadata", async ({ page, request }) => {
  await page.goto(article + "?from=feed");
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (text) => { document.body.dataset.copied = text; };
  });
  const copy = page.locator('[data-copy="markdown"]');
  await copy.click();
  await expect(copy).toHaveText("Copied");
  const source = await (await request.get("/articles/reliable-agents.md")).text();
  await expect(page.locator("body")).toHaveAttribute("data-copied", source);
  const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
  const cite = page.locator("[data-cite]");
  await cite.click();
  const plain = "Building Reliable AI Agents. Sevenzane Journal. 2026-12-16. " + canonical;
  const bibtex = [
    "@misc{sevenzane-reliable-agents,",
    "  title = {{Building Reliable AI Agents}},",
    "  organization = {Sevenzane Journal},",
    "  year = {2026},",
    "  date = {2026-12-16},",
    "  url = {" + canonical + "}",
    "}",
  ].join("\n");
  for (const [format, expected] of Object.entries({ plainText: plain, bibtex })) {
    const button = page.locator('[data-copy="' + format + '"]');
    expect(await page.locator('[data-citation="' + format + '"]').textContent()).toBe(expected);
    await button.click();
    await expect(button).toHaveText("Copied");
    await expect(page.locator("body")).toHaveAttribute("data-copied", expected);
  }
  await page.keyboard.press("Escape");
  await expect(cite).toBeFocused();
  await expect(page.locator(".citation-panel")).toBeHidden();
  await switchLanguage(page);
  await copy.click();
  await expect(copy).toHaveText("已复制");
});

test("denied clipboard selects the entire source or citation and restores focus", async ({ page, request }) => {
  await page.goto(article);
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new DOMException("Denied", "NotAllowedError"); };
  });
  const manual = page.locator(".manual-copy");
  const area = manual.locator("textarea");
  const source = await (await request.get("/articles/reliable-agents.md")).text();
  for (const format of ["markdown", "plainText", "bibtex"]) {
    if (format === "plainText") await page.locator("[data-cite]").click();
    const button = page.locator('[data-copy="' + format + '"]');
    const text = format === "markdown" ? source :
      await page.locator('[data-citation="' + format + '"]').textContent();
    await button.click();
    await expect(manual).toBeVisible();
    await expect(area).toBeFocused();
    expect(await area.evaluate((el: HTMLTextAreaElement) =>
      el.value.slice(el.selectionStart, el.selectionEnd))).toBe(text);
    if (format === "markdown") {
      await expect(manual.locator("a")).toHaveAttribute("href", "/articles/reliable-agents.md");
      await manual.getByRole("button", { name: "Close" }).click();
    } else {
      await expect(manual.locator("a")).toBeHidden();
      await page.keyboard.press("Escape");
    }
    await expect(manual).toBeHidden();
    await expect(button).toBeFocused();
  }
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-cite]")).toBeFocused();
});

test("reader tools fit the column and stay out of Pagefind and print", async ({ page }) => {
  await seedPosition(page);
  await page.goto(article);
  await page.evaluate(() => {
    window.print = () => { document.body.dataset.printed = "yes"; };
  });
  await page.locator("[data-print]").click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "yes");
  await page.locator("[data-cite]").click();
  for (const selector of [".article-toolbar", ".resume-banner", ".citation-panel", ".manual-copy"]) {
    await expect(page.locator(selector)).toHaveAttribute("data-pagefind-ignore", "");
  }
  const index = JSON.parse(readFileSync("dist/pagefind/pagefind-entry.json", "utf8"));
  expect(index.languages.en.page_count).toBe(4);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    for (let i = 0; i < 2; i++) {
      await expect(page.locator(".citation-panel")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const buttons = await page.locator(".reader-buttons button").evaluateAll((elements) =>
        elements.map((el) => {
          const { top, height, width } = el.getBoundingClientRect();
          return { top, height, width };
        }));
      expect(new Set(buttons.map((button) => button.top)).size).toBe(1);
      expect(buttons.every(({ width, height }) => width >= 44 && height >= 44)).toBe(true);
      await switchLanguage(page);
    }
  }

  // The bundled articles have no bibliography. Exercise the print rules on
  // representative markup without publishing any synthetic reference.
  await expect(page.locator(".references")).toHaveCount(0);
  await page.locator(".prose").evaluate((body) => body.insertAdjacentHTML("afterend",
    '<section class="references"><h2>References</h2><ol><li><a href="https://example.org/paper">Paper</a></li><li>Book</li></ol></section>',
  ));
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new Error("Denied"); };
  });
  await page.locator('[data-copy="markdown"]').click();
  await expect(page.locator(".manual-copy")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  for (const selector of [".article-toolbar", ".resume-banner", ".citation-panel", ".manual-copy"])
    await expect(page.locator(selector)).toBeHidden();
  await expect(page.locator(".references h2")).toBeVisible();
  await expect(page.locator(".references li").last()).toBeVisible();
  expect(await page.locator(".references a").evaluate((link) =>
    getComputedStyle(link, "::after").content)).toContain("https://example.org/paper");
});
