import { expect, test, type Page } from "@playwright/test";
import { computeSeriesProgress } from "../src/lib/series-progress";

const seriesPath = "/series/neural-optimization/";
const chapterOne = "/articles/gradient-descent/";
const chapterTwo = "/articles/training-dynamics/";
const progressKey = "sz:series-progress:v1";
const collectionRoutes = [
  "/articles/",
  "/topics/",
  "/topics/categories/machine-learning/",
  "/topics/categories/machine-learning/optimization/",
  "/topics/tags/python/",
  "/series/",
  seriesPath,
  "/archive/",
];

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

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

async function fits(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
    page.url(),
  ).toBe(true);
}

test("series progress helper intersects saved IDs with current ordered chapters", () => {
  const chapters = [{ id: "gradient-descent" }, { id: "training-dynamics" }];
  expect(
    computeSeriesProgress(chapters, [
      "gradient-descent",
      "removed-chapter",
      "speculative-decoding",
    ]),
  ).toEqual({
    completed: 1,
    total: 2,
    percent: 50,
    nextChapterId: "training-dynamics",
    mode: "continue",
  });
  expect(computeSeriesProgress(["a", "b"], [])).toEqual({
    completed: 0,
    total: 2,
    percent: 0,
    nextChapterId: "a",
    mode: "start",
  });
  expect(
    computeSeriesProgress(["training-dynamics", "gradient-descent"], [
      "gradient-descent",
      "training-dynamics",
    ]),
  ).toEqual({
    completed: 2,
    total: 2,
    percent: 100,
    nextChapterId: "training-dynamics",
    mode: "review",
  });
  expect(computeSeriesProgress([], ["gradient-descent"])).toEqual({
    completed: 0,
    total: 0,
    percent: 0,
    nextChapterId: undefined,
    mode: "start",
  });
});

test("collection headers share one rhythm and every route advances headings without skips", async ({
  page,
}) => {
  const errors = watchErrors(page);
  let headerStyle: Record<string, string> | undefined;
  for (const route of [
    ...collectionRoutes,
    "/about/",
    "/",
  ]) {
    await page.goto(route);
    await expect(page.locator("h1")).toHaveCount(1);
    const headings = await page
      .locator("main")
      .evaluate((main) =>
        Array.from(
          main.querySelectorAll("h1, h2, h3, h4, h5, h6"),
          (el) => Number(el.tagName.slice(1)),
        ),
      );
    expect(headings[0], route).toBe(1);
    for (let i = 1; i < headings.length; i++)
      expect(
        headings[i] <= headings[i - 1] + 1,
        `${route}: heading ${i - 1} (h${headings[i - 1]}) -> ${i} (h${headings[i]})`,
      ).toBe(true);

    if (collectionRoutes.includes(route)) {
      await expect(page.locator("h1.collection-header")).toHaveCount(1);
      const style = await page.locator(".collection-header").evaluate((el) => {
        const css = getComputedStyle(el);
        return {
          fontSize: css.fontSize,
          lineHeight: css.lineHeight,
          marginTop: css.marginTop,
          marginBottom: css.marginBottom,
          paddingBottom: css.paddingBottom,
          borderBottomWidth: css.borderBottomWidth,
          borderBottomStyle: css.borderBottomStyle,
        };
      });
      if (!headerStyle) headerStyle = style;
      else expect(style, route).toEqual(headerStyle);
    } else {
      await expect(page.locator(".collection-header")).toHaveCount(0);
    }
  }
  expect(errors).toEqual([]);
});

test("Topics cards have stable icons, bilingual notes, one category anchor and plain tag counts", async ({
  page,
  viewport,
}) => {
  await page.goto("/topics/");
  const cards = page.locator(".category-card");
  await expect(cards).toHaveCount(3);
  const expectedIcons: Record<string, string> = {
    "ai-agents": "network",
    "llm-systems": "layers",
    "machine-learning": "cube",
  };
  for (const [category, icon] of Object.entries(expectedIcons)) {
    const card = page.locator(`.category-card[data-category="${category}"]`);
    await expect(card).toHaveAttribute("data-icon", icon);
    await expect(card.locator(".category-card-head svg")).toHaveCount(1);
    const href = `/topics/categories/${category}/`;
    await expect(card.locator(`a[href="${href}"]`)).toHaveCount(1);
    await expect(card.locator(".category-description")).not.toBeEmpty();
    const count = await card.locator(".category-count").innerText();
    await expect(card.locator(".category-footer-meta [data-zh]")).toHaveText(
      count === "1" ? "article" : "articles",
    );
  }

  // Cards in the same grid row stretch to equal heights and pin their footers.
  const rows = await cards.evaluateAll((items) => {
    const groups = new Map<number, Element[]>();
    for (const item of items) {
      const box = item.getBoundingClientRect();
      const key = Math.round(box.top);
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    return [...groups.values()].map((group) =>
      group.map((card) => ({
        height: card.getBoundingClientRect().height,
        footerBottom: card
          .querySelector(".category-footer")!
          .getBoundingClientRect().bottom,
      })),
    );
  });
  if ((viewport?.width ?? 0) >= 931) {
    expect(rows.some((row) => row.length > 1)).toBe(true);
    for (const row of rows.filter((group) => group.length > 1)) {
      for (const item of row) {
        expect(Math.abs(item.height - row[0].height)).toBeLessThanOrEqual(1);
        expect(Math.abs(item.footerBottom - row[0].footerBottom)).toBeLessThanOrEqual(1);
      }
    }
  }

  const tags = page.locator("#tags a");
  expect(await tags.count()).toBeGreaterThan(0);
  for (const tag of await tags.all()) {
    await expect(tag.locator("span")).toHaveText(/^\d+$/);
    await expect(tag).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(tag).toHaveCSS("border-top-width", "0px");
    await expect(tag.locator("span")).toHaveCSS("font-variant-numeric", "tabular-nums");
  }

  await switchLanguage(page);
  await expect(page.locator("#tags > h2")).toHaveText("按标签探索");
  await expect(cards.locator(".category-footer-meta [data-zh]")).toHaveText([
    "篇文章", "篇文章", "篇文章",
  ]);
  await expect(
    page.locator('.category-card[data-category="ai-agents"] .category-description'),
  ).toContainText("工具契约");
  await expect(
    page.locator('.category-card[data-category="llm-systems"] .category-description'),
  ).toContainText("预填充");

  await switchLanguage(page);
  await page
    .locator(
      '.category-card[data-category="machine-learning"] .category-children a[href$="/optimization/"]',
    )
    .click();
  await expect(page).toHaveURL(
    "/topics/categories/machine-learning/optimization/",
  );
});

test("series list renders learning paths with unique pattern IDs, totals and no invented status", async ({
  page,
}) => {
  await page.goto("/articles/");
  const minutesFor = async (id: string) => {
    const text = await page.locator(`[data-article-id="${id}"] .meta`).innerText();
    return Number(text.match(/(\d+)\s*min read/)?.[1]);
  };
  const expectedMinutes =
    (await minutesFor("gradient-descent")) +
    (await minutesFor("training-dynamics"));

  await page.goto("/series/");
  const card = page.locator(".series-path-card[data-series-id='neural-optimization']");
  await expect(card).toHaveCount(1);
  await expect(card.locator("h2")).toHaveCount(1);
  await expect(card.locator("h3")).toHaveCount(0);
  await expect(card.locator("h2 a")).toHaveAttribute("href", seriesPath);
  await expect(card.locator(".series-path-meta")).toContainText("2 chapters");
  await expect(card.locator(".series-path-meta")).toContainText(
    `${expectedMinutes} min read`,
  );
  await expect(card.locator(".series-status")).toHaveCount(0);
  await expect(card.locator(".series-prerequisites")).toHaveCount(0);
  await expect(card).not.toContainText(/ongoing|进行中/i);
  const patternIds = await page
    .locator("svg pattern[id]")
    .evaluateAll((nodes) => nodes.map((node) => node.id));
  expect(patternIds).toContain("series-neural-optimization-dots");
  expect(new Set(patternIds).size).toBe(patternIds.length);

  await switchLanguage(page);
  await expect(card.locator(".series-path-meta")).toContainText("共 2 章");
  await expect(card.locator("[data-series-cta]")).toHaveText(/开始阅读/);
});

test("chapter checkboxes drive Start, Continue and Review across pages, reload and locales", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto(seriesPath);
  const cta = page.locator("[data-series-cta]").first();
  const boxes = page.locator("input[data-chapter-complete]");
  await expect(boxes).toHaveCount(2);
  for (const box of await boxes.all()) {
    await expect(box).not.toBeChecked();
    await expect(box).toHaveAttribute("data-pagefind-ignore", "");
    await expect(box).toHaveAccessibleName(/.+/);
    const labelBox = (await box.locator("xpath=..").boundingBox())!;
    expect(labelBox.height).toBeGreaterThanOrEqual(44);
  }
  await expect(cta).toHaveText("Start reading");
  expect(new URL((await cta.getAttribute("href"))!, page.url()).pathname).toBe(
    chapterOne,
  );

  await boxes.nth(0).check();
  await expect(cta).toHaveText("Continue reading");
  await expect(cta).toHaveAttribute("data-mode", "continue");
  const completedTitle = page.locator('[data-chapter-row][data-completed="true"] h3 a');
  const muted = await page.locator("main").evaluate((main) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--muted)";
    main.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(completedTitle).toHaveCSS("color", muted);
  expect(new URL((await cta.getAttribute("href"))!, page.url()).pathname).toBe(
    chapterTwo,
  );
  await expect(
    page.locator('[data-series-progressbar]').first(),
  ).toHaveAttribute("aria-valuenow", "50");
  await expect(page.locator("[data-series-progress-label]").first()).toHaveText(
    "1 of 2 chapters completed",
  );
  await expect(boxes.nth(1)).not.toBeChecked();
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!),
      progressKey,
    ),
  ).toEqual({ "neural-optimization": ["gradient-descent"] });

  // ClientRouter navigation to the series index picks up the same store.
  await page.locator('.breadcrumb a[href="/series/"]').click();
  await expect(page).toHaveURL("/series/");
  const card = page.locator(".series-path-card");
  await expect(card.locator("[data-series-cta]")).toHaveText("Continue reading");
  await expect(card.locator("[data-series-progressbar]")).toHaveAttribute(
    "aria-valuenow",
    "50",
  );
  await page.reload();
  await expect(card.locator("[data-series-cta]")).toHaveText("Continue reading");

  // Continue goes to the first incomplete chapter, Review back to chapter one.
  await card.locator("[data-series-cta]").click();
  await expect(page).toHaveURL(chapterTwo);
  await page.goto(seriesPath);
  await boxes.nth(1).check();
  await expect(cta).toHaveText("Review");
  await expect(cta).toHaveAttribute("data-mode", "review");
  await expect(cta).toHaveAttribute("href", chapterOne);
  await expect(boxes.nth(0)).toBeChecked();
  await cta.click();
  await expect(page).toHaveURL(chapterOne);

  await page.goto(seriesPath);
  await boxes.nth(0).uncheck();
  await expect(cta).toHaveText("Continue reading");
  await expect(cta).toHaveAttribute("href", chapterOne);
  await boxes.nth(1).uncheck();
  await expect(cta).toHaveText("Start reading");

  await boxes.nth(0).check();
  await switchLanguage(page);
  await expect(cta.locator("[data-series-cta-label]")).toHaveText("继续阅读");
  await expect(page.locator("[data-series-progress-label]").first()).toHaveText(
    "共 2 章，已完成 1 章",
  );
  await expect(boxes.nth(0)).toHaveAccessibleName(/本章已完成/);
  await switchLanguage(page);
  await expect(cta.locator("[data-series-cta-label]")).toHaveText(
    "Continue reading",
  );
  expect(errors).toEqual([]);
});

test("series progress syncs across tabs and survives ClientRouter swaps", async ({
  page,
  context,
}) => {
  await page.goto(seriesPath);
  const other = await context.newPage();
  await other.goto("/series/");
  const cardCta = other.locator(".series-path-card [data-series-cta]");
  await expect(cardCta).toHaveText("Start reading");

  await page.locator('input[data-chapter-complete="gradient-descent"]').check();
  await expect(cardCta).toHaveText("Continue reading");
  await expect(other.locator("[data-series-progressbar]")).toHaveAttribute(
    "aria-valuenow",
    "50",
  );

  // Round-trip through Home and back with ClientRouter, then toggle once.
  await page.goto("/series/");
  await page.locator('.series-path-card h2 a').click();
  await expect(page).toHaveURL(seriesPath);
  const first = page.locator('input[data-chapter-complete="gradient-descent"]');
  await expect(first).toBeChecked();
  await first.uncheck();
  await expect(page.locator("[data-series-cta]").first()).toHaveText(
    "Start reading",
  );
  await expect(cardCta).toHaveText("Start reading");
  await other.close();
});

test("series progress store validates bounds and rejects malformed IDs and values", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4438/series/");
  const result = await page.evaluate(
    async ({ path, key }) => {
      const store: typeof import("../src/lib/reader-store") =
        await import(path);
      localStorage.setItem(
        key,
        JSON.stringify({
          "neural-optimization": [
            "gradient-descent",
            "gradient-descent",
            "../bad",
            12,
          ],
          "bad series/id": ["gradient-descent"],
          "not-array": "gradient-descent",
          "empty-series": [],
        }),
      );
      const initial = store.readSeriesProgress("neural-optimization");

      const many: Record<string, string[]> = {};
      for (let i = 0; i < 55; i++)
        many["series-" + i] = Array.from({ length: 210 }, (_, n) => n.toString(36));
      const raw = JSON.stringify(many);
      localStorage.setItem(key, raw);
      store.setChapterCompleted("active-series", "chapter-1", true);
      store.setChapterCompleted("active-series", "../invalid", true);
      store.setChapterCompleted("invalid/id", "chapter-1", true);
      const stored = JSON.parse(localStorage.getItem(key)!);
      store.setChapterCompleted("active-series", "chapter-1", false);
      const afterRemove = store.readSeriesProgress("active-series");
      return { initial, stored, afterRemove, length: raw.length };
    },
    { path: "/src/lib/reader-store.ts", key: progressKey },
  );
  expect(result.initial).toEqual(["gradient-descent"]);
  expect(result.length).toBeLessThanOrEqual(65_536);
  expect(Object.keys(result.stored)).toEqual([
    "active-series",
    ...Array.from({ length: 49 }, (_, i) => "series-" + i),
  ]);
  expect(result.stored["active-series"]).toEqual(["chapter-1"]);
  const expected = Array.from({ length: 200 }, (_, n) => n.toString(36));
  for (let i = 0; i < 49; i++)
    expect(result.stored["series-" + i]).toEqual(expected);
  expect(result.afterRemove).toEqual([]);
});

test("completing a chapter prunes stale IDs before the chapter limit", async ({ page }) => {
  await page.addInitScript((key) => {
    const stale = Array.from({ length: 200 }, (_, n) => "removed-" + n);
    localStorage.setItem(key, JSON.stringify({ "neural-optimization": stale }));
  }, progressKey);
  await page.goto(seriesPath);
  const first = page.locator('input[data-chapter-complete="gradient-descent"]');
  await first.check();
  await expect(first).toBeChecked();
  const saved = () => page.evaluate((key) =>
    JSON.parse(localStorage.getItem(key)!)["neural-optimization"], progressKey);
  expect(await saved()).toEqual(["gradient-descent"]);
  await page.locator('input[data-chapter-complete="training-dynamics"]').check();
  expect(await saved()).toEqual(["training-dynamics", "gradient-descent"]);
});

test("progress prioritizes new completions at chapter and serialized limits", async ({ page }) => {
  await page.goto("http://127.0.0.1:4438/series/");
  const result = await page.evaluate(async ({ path, key }) => {
    const store: typeof import("../src/lib/reader-store") = await import(path);
    const chapters = Array.from({ length: 200 }, (_, n) => String(n).padStart(160, "x"));
    localStorage.setItem(key, JSON.stringify({ full: chapters }));
    store.setChapterCompleted("full", "newest", true);
    const full = store.readSeriesProgress("full");

    localStorage.setItem(key, JSON.stringify({ full: [...chapters, "still-current"] }));
    store.setChapterCompleted("full", "newest", true, ["still-current", "newest"]);
    const pruned = store.readSeriesProgress("full");

    const near = {
      recent: chapters,
      older: chapters,
      oldest: [chapters[0]],
      stale: chapters.slice(0, 2),
    };
    const newest = "n".repeat(160);
    const raw = JSON.stringify(near);
    localStorage.setItem(key, raw);
    store.setChapterCompleted("active", newest, true);
    const saved = localStorage.getItem(key)!;
    return {
      full, pruned, before: raw.length, after: saved.length,
      untrimmed: JSON.stringify({ active: [newest], ...near }).length,
      keys: Object.keys(JSON.parse(saved)),
      active: store.readSeriesProgress("active"),
    };
  }, { path: "/src/lib/reader-store.ts", key: progressKey });
  expect(result.full).toHaveLength(200);
  expect(result.full[0]).toBe("newest");
  expect(result.full.at(-1)).toBe("198".padStart(160, "x"));
  expect(result.pruned).toEqual(["newest", "still-current"]);
  expect(result.before).toBeGreaterThan(65_536);
  expect(result.untrimmed).toBeGreaterThan(65_536);
  expect(result.after).toBeLessThanOrEqual(65_536);
  expect(result.keys).toEqual(["active", "recent", "older"]);
  expect(result.active).toEqual(["n".repeat(160)]);
});

test("stale and draft chapter IDs never inflate rendered series progress", async ({
  page,
}) => {
  await page.addInitScript(
    ({ key }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          "neural-optimization": [
            "gradient-descent",
            "speculative-decoding",
            "deleted-chapter",
          ],
        }),
      );
    },
    { key: progressKey },
  );
  await page.goto(seriesPath);
  await expect(page.locator("[data-series-progressbar]").first()).toHaveAttribute(
    "aria-valuenow",
    "50",
  );
  await expect(page.locator('input[data-chapter-complete]:checked')).toHaveCount(1);
  await expect(
    page.locator('input[data-chapter-complete="gradient-descent"]'),
  ).toBeChecked();
  await expect(page.locator("[data-series-cta]").first()).toHaveAttribute(
    "href",
    chapterTwo,
  );
  await expect(page.locator("main")).not.toContainText("Speculative Decoding");
});

for (const failure of ["corrupt", "blocked", "quota"]) {
  test(failure + " series progress storage keeps working in the current tab", async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.addInitScript(
      ({ failure, key }) => {
        if (failure === "corrupt") {
          localStorage.setItem(key, "{broken json");
          return;
        }
        if (failure === "blocked") {
          Object.defineProperty(window, "localStorage", {
            get() {
              throw new DOMException("Blocked", "SecurityError");
            },
          });
        } else {
          Storage.prototype.setItem = () => {
            throw new DOMException("Full", "QuotaExceededError");
          };
        }
      },
      { failure, key: progressKey },
    );
    await page.goto(seriesPath);
    const box = page.locator('input[data-chapter-complete="gradient-descent"]');
    await box.check();
    await expect(box).toBeChecked();
    await expect(page.locator("[data-series-cta]").first()).toHaveText(
      "Continue reading",
    );
    await page.locator('.breadcrumb a[href="/series/"]').click();
    await expect(page.locator(".series-path-card [data-series-cta]")).toHaveText(
      "Continue reading",
    );
    expect(errors).toEqual([]);
  });
}

test("compact archive titles have 44px link targets", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/archive/");
  const links = page.locator(".archive-row a");
  await expect(links).toHaveCount(4);
  for (const link of await links.all())
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("archive groups collapsible years with UTC dates, jumps and print restoration", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto("/archive/");
  const years = page.locator("details.archive-year");
  await expect(years).toHaveCount(2);
  await expect(page.locator(".archive-year h2")).toHaveText(["2026", "2025"]);
  await expect(page.locator(".archive-year-count")).toHaveText(["3", "1"]);
  await expect(page.locator(".archive-year-meta [data-zh]")).toHaveText(["articles", "article"]);
  await expect(page.locator(".archive-row time")).toHaveText([
    "DEC 16",
    "NOV 24",
    "OCT 08",
    "SEP 12",
  ]);
  await expect(page.locator(".archive-jumps a")).toHaveCount(2);
  for (const year of await years.all())
    await expect(year).toHaveJSProperty("open", true);

  // Independent collapse and multi-year jump opening.
  await years.nth(0).locator("summary").click();
  await expect(years.nth(0)).toHaveJSProperty("open", false);
  await expect(years.nth(0).locator(".archive-row").first()).toBeHidden();
  await years.nth(1).locator("summary").click();
  await expect(years.nth(1)).toHaveJSProperty("open", false);
  await page.locator('.archive-jumps a[href="#archive-2026"]').click();
  await expect(years.nth(0)).toHaveJSProperty("open", true);
  await expect(page).toHaveURL(/\/archive\/#archive-2026$/);

  await switchLanguage(page);
  await expect(page.locator(".archive-row time")).toHaveText([
    "12月16日",
    "11月24日",
    "10月8日",
    "9月12日",
  ]);
  await expect(page.locator("main")).toContainText("12月");
  await switchLanguage(page);

  // beforeprint opens every year; afterprint restores the exact prior state.
  await years.nth(1).evaluate((el: HTMLDetailsElement) => (el.open = false));
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(years.nth(0)).toHaveJSProperty("open", true);
  await expect(years.nth(1)).toHaveJSProperty("open", true);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".archive-jumps")).toBeHidden();
  await expect(page.locator(".archive-row").last()).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await page.emulateMedia({ media: "screen" });
  await expect(years.nth(0)).toHaveJSProperty("open", true);
  await expect(years.nth(1)).toHaveJSProperty("open", false);
  expect(errors).toEqual([]);
});

test("series progress chrome and checkboxes stay out of print", async ({ page }) => {
  for (const route of ["/series/", seriesPath]) {
    await page.goto(route);
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".series-progress").first()).toBeHidden();
    await expect(page.locator(".series-cta").first()).toBeHidden();
    if (route === seriesPath) {
      await expect(page.locator(".chapter-complete").first()).toBeHidden();
      await expect(page.locator("input[data-chapter-complete]").first()).toBeHidden();
      await expect(page.locator("ol h3 a").first()).toBeVisible();
    }
    await page.emulateMedia({ media: "screen" });
  }
});

test("collection pages do not overflow horizontally in EN, ZH or dark theme", async ({
  page,
}) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    for (const route of collectionRoutes) {
      await page.goto(route);
      await fits(page);
      await switchLanguage(page);
      await fits(page);
      await switchLanguage(page);
    }
  }
  await page.evaluate(() => localStorage.setItem("theme", "dark"));
  await page.goto("/topics/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await fits(page);
  await page.goto("/series/");
  await fits(page);
});
