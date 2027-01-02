import {
  expect,
  test as base,
  type CDPSession,
  type Locator,
  type Page,
} from "@playwright/test";

// R3-3 — real-pointer card interaction, selection, touch and multi-viewport
// regression suite. Every gesture is a real mouse, keyboard or touch input;
// selections are produced by dragging, never by faking a Range via addRange().
const BASE_ORIGIN = "http://127.0.0.1:4437";
const DEV_ORIGIN = "http://127.0.0.1:4438";

const reliable = "/articles/reliable-agents/";
const training = "/articles/training-dynamics/";
const gradient = "/articles/gradient-descent/";
const llm = "/articles/llm-inference/";
const seriesDetail = "/series/neural-optimization/";
const experiment = "/articles/gradient-descent/#experiment";

const overflowRoutes = [
  "/",
  "/articles/",
  "/topics/",
  "/topics/categories/llm-systems/inference/",
  "/topics/tags/optimization/",
  "/series/",
  seriesDetail,
  "/archive/",
  "/about/",
] as const;

const customLayouts = {
  home: { width: "custom", measure: 720 },
  articles: { width: "custom", measure: 620 },
  topics: { width: "custom", measure: 620 },
  series: { width: "custom", measure: 620 },
  archive: { width: "custom", measure: 560 },
  about: { width: "custom", measure: 560 },
  reader: { width: "custom", measure: 560 },
} as const;

type NavState = { loads: number; swaps: number; token: string };
type Theme = "light" | "dark";
type Locale = "en" | "zh-CN";

declare global {
  interface Window {
    __cardNav?: NavState;
    __cardClicks?: Array<{
      prevented: boolean;
      primary: boolean;
    }>;
  }
}

// Design slices must not add console noise, so mirror the e2e audit fixture.
const test = base.extend<{ audit: void }>({
  audit: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error")
          errors.push(message.text() + " " + message.location().url);
      });
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

// Every test drives its own viewport, including the 320/390/768px passes and
// the explicit hasTouch context, so the mobile project would only duplicate it.
test.skip(
  ({ viewport }) => (viewport?.width ?? 0) < 931,
  "the desktop project drives every viewport and the explicit touch context",
);

const fullUrl = (path: string, origin = BASE_ORIGIN) =>
  new URL(path, origin).href;

async function installNavTracker(page: Page) {
  await page.addInitScript(() => {
    const state = { loads: 0, swaps: 0, token: Math.random().toString(36).slice(2) };
    window.__cardNav = state;
    document.addEventListener("astro:page-load", () => {
      state.loads += 1;
    });
    document.addEventListener("astro:before-swap", () => {
      state.swaps += 1;
    });
  });
}

async function navState(page: Page): Promise<NavState> {
  const state = await page.evaluate(() => window.__cardNav);
  if (!state) throw new Error("Navigation tracker was not installed");
  return state;
}

async function gotoReady(page: Page, path: string, origin = BASE_ORIGIN) {
  await page.goto(fullUrl(path, origin));
  await page.waitForFunction(() => {
    const tracker = window.__cardNav;
    return !tracker || tracker.loads >= 1;
  });
}

async function expectSingleSwap(
  page: Page,
  before: NavState,
  expectedPath: string,
  origin = BASE_ORIGIN,
) {
  const expectedUrl = fullUrl(expectedPath, origin);
  await expect(page).toHaveURL(expectedUrl);
  await expect
    .poll(async () => (await navState(page)).loads - before.loads, {
      timeout: 6000,
    })
    .toBe(1);
  const after = await navState(page);
  expect(after.swaps - before.swaps, `before-swap count for ${expectedUrl}`).toBe(1);
  expect(after.token, `ClientRouter token for ${expectedUrl}`).toBe(before.token);
  // Give any duplicate navigation a chance to fire before the final assertion.
  await page.waitForTimeout(250);
  const settled = await navState(page);
  expect(
    settled.loads - before.loads,
    `astro:page-load count for ${expectedUrl}`,
  ).toBe(1);
  expect(
    settled.swaps - before.swaps,
    `astro:before-swap count for ${expectedUrl}`,
  ).toBe(1);
  expect(settled.token, `no full reload for ${expectedUrl}`).toBe(before.token);
}

async function clickAndSwap(
  page: Page,
  action: () => Promise<void>,
  expectedPath: string,
  origin = BASE_ORIGIN,
) {
  const before = await navState(page);
  await action();
  await expectSingleSwap(page, before, expectedPath, origin);
}

async function expectNoNavigation(
  page: Page,
  action: () => Promise<void>,
  settleMs = 250,
) {
  const beforeUrl = page.url();
  const before = await navState(page);
  await action();
  await page.waitForTimeout(settleMs);
  const after = await navState(page);
  expect(page.url(), "URL stays unchanged").toBe(beforeUrl);
  expect(after.loads - before.loads, "astro:page-load delta").toBe(0);
  expect(after.swaps - before.swaps, "astro:before-swap delta").toBe(0);
  expect(after.token).toBe(before.token);
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.race([
      Promise.all(
        document.getAnimations().map((animation) =>
          animation.finished.catch(() => undefined),
        ),
      ),
      new Promise((resolve) => setTimeout(resolve, 600)),
    ]);
  });
}

async function boxOf(locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  await locator.page().evaluate(() => document.fonts.ready);
  const box = await locator.boundingBox();
  if (!box) throw new Error(`Element has no bounding box: ${locator}`);
  return box;
}

async function clickCenter(page: Page, locator: Locator) {
  const box = await boxOf(locator);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

// A real mouse drag across an element's first line. Returns the live
// window.getSelection() string so callers can assert it is non-empty.
async function dragSelect(locator: Locator, dx = 120) {
  const page = locator.page();
  await locator.hover();
  await settle(page);
  const box = await boxOf(locator);
  const y = box.y + Math.min(12, Math.max(4, box.height / 2));
  const x = box.x + 3;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  return page.evaluate(() => window.getSelection()?.toString().trim() ?? "");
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

async function tokenColor(page: Page, name: string) {
  return page.evaluate((token) => {
    const probe = document.createElement("span");
    probe.style.color = `var(--${token})`;
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, name);
}

async function transformOf(locator: Locator) {
  return locator.evaluate((element) => {
    const raw = getComputedStyle(element).transform;
    const match = raw.match(/^matrix\(([^)]+)\)$/);
    const values = match ? match[1].split(",").map(Number) : [];
    if (values.length !== 6)
      return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, raw };
    return {
      a: values[0],
      b: values[1],
      c: values[2],
      d: values[3],
      e: values[4],
      f: values[5],
      raw,
    };
  });
}

async function buttonMetrics(locator: Locator) {
  return locator.evaluate((element) => {
    const css = getComputedStyle(element);
    return {
      weight: css.fontWeight,
      width: element.getBoundingClientRect().width,
    };
  });
}

async function applyPreferences(
  page: Page,
  prefs: {
    locale: Locale;
    theme: Theme;
    fontScale: number;
    layouts: Record<string, { width: string; measure: number }>;
  },
) {
  await page.evaluate((value) => {
    localStorage.setItem("theme", value.theme);
    localStorage.setItem("locale", value.locale);
    localStorage.setItem(
      "sz:user-prefs:v1",
      JSON.stringify({
        version: 1,
        fontScale: value.fontScale,
        leading: 1.8,
        layouts: value.layouts,
      }),
    );
  }, prefs);
}

async function expectNoHorizontalOverflow(page: Page, context: string) {
  await page.evaluate(() => document.fonts.ready);
  const metrics = await page.evaluate(() => {
    const root = document.documentElement;
    return {
      scrollWidth: root.scrollWidth,
      clientWidth: root.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
      lang: root.lang,
      theme: root.dataset.theme,
      width: root.dataset.width,
      fontScale: root.style.getPropertyValue("--font-scale").trim(),
    };
  });
  expect(
    metrics.scrollWidth,
    `${context} document overflow`,
  ).toBeLessThanOrEqual(metrics.clientWidth);
  expect(
    metrics.bodyScrollWidth,
    `${context} body overflow`,
  ).toBeLessThanOrEqual(metrics.clientWidth);
  return metrics;
}

async function touchSwipe(
  client: CDPSession,
  page: Page,
  start: { x: number; y: number },
  end: { x: number; y: number },
  steps = 8,
) {
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: start.x, y: start.y, id: 1 }],
  });
  for (let step = 1; step <= steps; step++) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          x: start.x + ((end.x - start.x) * step) / steps,
          y: start.y + ((end.y - start.y) * step) / steps,
          id: 1,
        },
      ],
    });
    await page.waitForTimeout(10);
  }
  await client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await page.waitForTimeout(350);
}

// ── 1. Real-pointer navigation and single-swap verification ──────────────

test("Home card surfaces each trigger exactly one navigation", async ({
  page,
}) => {
  await installNavTracker(page);

  await gotoReady(page, "/");
  const feature = page.locator(".feature");
  await expect(feature.locator("h2 a")).toHaveAttribute("href", reliable);
  await clickAndSwap(
    page,
    () => feature.locator(".feature-text > p").click(),
    reliable,
  );

  await gotoReady(page, "/");
  await clickAndSwap(
    page,
    () => clickCenter(page, page.locator(".feature .illustration")),
    reliable,
  );

  await gotoReady(page, "/");
  await clickAndSwap(
    page,
    () => clickCenter(page, page.locator(".feature-cta")),
    reliable,
  );

  // Latest Articles compact row description.
  await gotoReady(page, "/");
  const latestRow = page.locator(".columns section .row").first();
  await expect(latestRow.locator("a[data-card-primary]")).toHaveAttribute(
    "href",
    training,
  );
  await clickAndSwap(page, () => latestRow.locator("p").click(), training);

  // Compact Series row description on the home aside.
  await gotoReady(page, "/");
  const seriesRow = page.locator(".columns aside .row").first();
  await expect(seriesRow.locator("a[data-card-primary]")).toHaveAttribute(
    "href",
    seriesDetail,
  );
  await clickAndSwap(page, () => seriesRow.locator("p").click(), seriesDetail);

  // The draft-backed secondary featured card exists only on the dev server.
  await gotoReady(page, "/", DEV_ORIGIN);
  await expect(page.locator(".feature-secondary article")).toHaveCount(1);
  const secondary = page.locator(".feature-secondary article").first();
  await expect(secondary.locator("a[data-card-primary]")).toHaveAttribute(
    "href",
    reliable,
  );
  await clickAndSwap(
    page,
    async () => {
      const box = await boxOf(secondary);
      await page.mouse.click(box.x + 10, box.y + 10);
    },
    reliable,
    DEV_ORIGIN,
  );
});

test("Articles list row excerpt and blank padding each swap once", async ({
  page,
}) => {
  await installNavTracker(page);
  await gotoReady(page, "/articles/");
  const rows = page.locator(".article-list .row");
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toHaveAttribute("data-article-id", "reliable-agents");
  await clickAndSwap(page, () => rows.first().locator("p").click(), reliable);

  await gotoReady(page, "/articles/");
  const second = rows.nth(1);
  await expect(second).toHaveAttribute("data-article-id", "training-dynamics");
  await clickAndSwap(
    page,
    async () => {
      const box = await boxOf(second);
      // Bottom padding of the row is non-interactive blank space.
      await page.mouse.click(box.x + box.width / 2, box.y + box.height - 5);
    },
    training,
  );
});

test("Topics overview cards and topic detail rows swap once", async ({
  page,
}) => {
  await installNavTracker(page);

  await gotoReady(page, "/topics/");
  const card = page.locator('.category-card[data-category="ai-agents"]');
  await expect(card.locator("a[data-card-primary]")).toHaveAttribute(
    "href",
    "/topics/categories/ai-agents/",
  );
  await clickAndSwap(
    page,
    () => card.locator(".category-description").click(),
    "/topics/categories/ai-agents/",
  );

  await gotoReady(page, "/topics/categories/llm-systems/inference/");
  const detailRows = page.locator(".article-list .row");
  await expect(detailRows).toHaveCount(1);
  await expect(detailRows.first()).toHaveAttribute(
    "data-article-id",
    "llm-inference",
  );
  await clickAndSwap(
    page,
    () => detailRows.first().locator("p").click(),
    llm,
  );

  await gotoReady(page, "/topics/tags/optimization/");
  const tagRows = page.locator(".article-list .row");
  await expect(tagRows).toHaveCount(2);
  await expect(tagRows.first()).toHaveAttribute(
    "data-article-id",
    "training-dynamics",
  );
  await clickAndSwap(
    page,
    () => tagRows.first().locator("p").click(),
    training,
  );
});

test("Series overview cards and series detail chapter cards swap once", async ({
  page,
}) => {
  await installNavTracker(page);

  await gotoReady(page, "/series/");
  const card = page.locator(
    '.series-path-card[data-series-id="neural-optimization"]',
  );
  await expect(card.locator("a[data-card-primary]")).toHaveAttribute(
    "href",
    seriesDetail,
  );
  await clickAndSwap(
    page,
    () => card.locator(".series-path-body > p").first().click(),
    seriesDetail,
  );

  await gotoReady(page, "/series/");
  await clickAndSwap(
    page,
    () => card.locator(".series-path-art").click(),
    seriesDetail,
  );

  await gotoReady(page, "/series/");
  await clickAndSwap(
    page,
    async () => {
      const box = await boxOf(card);
      await page.mouse.click(box.x + 8, box.y + 8);
    },
    seriesDetail,
  );

  await gotoReady(page, seriesDetail);
  const chapters = page.locator(".chapter-card");
  await expect(chapters).toHaveCount(2);
  await expect(chapters.first().locator("a[data-card-primary]")).toHaveAttribute(
    "href",
    gradient,
  );
  await expect(chapters.nth(1).locator("a[data-card-primary]")).toHaveAttribute(
    "href",
    training,
  );
  await clickAndSwap(
    page,
    () => chapters.first().locator("p").click(),
    gradient,
  );

  await gotoReady(page, seriesDetail);
  await clickAndSwap(
    page,
    () => chapters.nth(1).locator("p").click(),
    training,
  );
});

test("Archive row date and metadata, and the About project description swap once", async ({
  page,
}) => {
  await installNavTracker(page);

  await gotoReady(page, "/archive/");
  const rows = page.locator(".archive-row");
  await expect(rows).toHaveCount(4);
  await expect(rows.first().locator("time")).toHaveText("DEC 16");
  await clickAndSwap(
    page,
    () => rows.first().locator("time").click(),
    reliable,
  );

  await gotoReady(page, "/archive/");
  const second = page.locator(".archive-row").nth(1);
  await expect(second.locator("a[data-card-primary]")).toHaveAttribute(
    "href",
    training,
  );
  await clickAndSwap(
    page,
    () => second.locator(".archive-row-meta").click(),
    training,
  );

  await gotoReady(page, "/about/");
  const project = page.locator(".about-project-card");
  await expect(project.locator("a[data-card-primary]")).toHaveAttribute(
    "href",
    experiment,
  );
  await clickAndSwap(
    page,
    () => project.locator(".about-project-description").click(),
    experiment,
  );
  await expect(page.locator("#experiment")).toBeVisible();
});

// ── 2. Real mouse-drag selection and stale selection isolation ───────────

test("real mouse drag selects card descriptions without navigating", async ({
  page,
}) => {
  await installNavTracker(page);
  const cases = [
    {
      route: "/",
      selector: ".feature-text > p",
      name: "home feature description",
    },
    {
      route: "/articles/",
      selector: ".article-list .row p",
      name: "articles row excerpt",
    },
    {
      route: "/topics/",
      selector:
        '.category-card[data-category="ai-agents"] .category-description',
      name: "topics category description",
    },
    {
      route: "/series/",
      selector: ".series-path-body > p",
      name: "series path description",
    },
  ] as const;

  for (const item of cases) {
    await gotoReady(page, item.route);
    const target = page.locator(item.selector).first();
    await expectNoNavigation(page, async () => {
      const raw = await dragSelect(target);
      expect(raw.length, `${item.name} selection length`).toBeGreaterThan(0);
      const selected = raw.replace(/\s+/g, " ").trim();
      const text = (await target.innerText()).replace(/\s+/g, " ").trim();
      expect(text, `${item.name} selection stays inside the card`).toContain(
        selected,
      );
    }, 200);
  }
});

test("real mouse drag across headline links selects text and cancels primary navigation", async ({
  page,
  browserName,
}) => {
  await installNavTracker(page);
  for (const [route, selector] of [
    ["/", ".feature"],
    ["/articles/", ".article-list .row"],
  ] as const) {
    const card = page.locator(selector).first();
    const link = card.locator("h2 a[data-card-primary]");
    for (const followUp of ["body", "headline"]) {
      await gotoReady(page, route);
      await link.hover();
      await settle(page);
      const { edge, inside, end, y } = await link.evaluate((anchor) => {
        const text = anchor.firstChild!;
        const range = document.createRange();
        const character = (index: number) => {
          range.setStart(text, index);
          range.setEnd(text, index + 1);
          return range.getBoundingClientRect();
        };
        const first = character(0);
        const start = character(2);
        const last = character(10);
        window.__cardClicks = [];
        // Runs after the card's document capture listener and before ClientRouter.
        document.addEventListener(
          "click",
          (event) => {
            window.__cardClicks!.push({
              prevented: event.defaultPrevented,
              primary:
                event.target instanceof Element &&
                !!event.target.closest("a[data-card-primary]"),
            });
          },
          true,
        );
        return {
          edge: first.left - 4,
          // Avoid ambiguous caret hit testing at a glyph's exact midpoint.
          inside: Math.round(start.left + start.width / 3),
          end: last.left + last.width / 2,
          y: start.top + start.height / 2,
        };
      });

      const drag = async (from: number) => {
        await expectNoNavigation(page, async () => {
          await page.mouse.move(from, y);
          await page.mouse.down();
          await page.mouse.move(end, y, { steps: 8 });
          await page.mouse.up();
        });
        // Native selection drags can issue pointercancel and no click at all.
        const clicks = await page.evaluate(() => window.__cardClicks!.splice(0));
        expect(
          clicks.filter((c) => c.primary && !c.prevented),
          `${route} unprevented primary clicks during drag from ${from}`,
        ).toEqual([]);
      };
      const expectHeadlineSelection = async () => {
        const selected = await link.evaluate((anchor) => {
          const selection = window.getSelection();
          return selection?.containsNode(anchor, true)
            ? selection.toString().trim()
            : "";
        });
        expect(selected.length, `${route} headline selection`).toBeGreaterThan(0);
        expect(await link.innerText()).toContain(selected);
      };

      if (followUp === "body") {
        await drag(inside);
        if (browserName === "chromium") await expectHeadlineSelection();
      } else {
        await drag(edge);
        await expectHeadlineSelection();
        await drag(inside);
      }

      // Start each follow-up with a fresh, live selection on the same headline.
      await page.evaluate(() => window.getSelection()?.removeAllRanges());
      await drag(edge);
      await expectHeadlineSelection();
      await clickAndSwap(
        page,
        () =>
          followUp === "body"
            ? card.locator("p").first().click()
            : page.mouse.click(inside, y),
        reliable,
      );
    }
  }
});

test("stale selection in one card never blocks a normal click on another", async ({
  page,
}) => {
  await installNavTracker(page);
  await gotoReady(page, "/articles/");
  const rows = page.locator(".article-list .row");
  const first = rows.nth(0);
  const second = rows.nth(1);
  await expect(first).toHaveAttribute("data-article-id", "reliable-agents");
  await expect(second).toHaveAttribute("data-article-id", "training-dynamics");

  const selected = await dragSelect(first.locator("p"));
  expect(selected.length).toBeGreaterThan(0);
  expect(
    await page.evaluate(
      () => window.getSelection()?.toString().trim().length ?? 0,
    ),
  ).toBeGreaterThan(0);

  const before = await navState(page);
  await second.locator("p").click();
  await expectSingleSwap(page, before, training);
});

test("large drags over illustration and blank whitespace never navigate", async ({
  page,
}) => {
  await installNavTracker(page);
  await gotoReady(page, "/");

  const illustration = page.locator(".feature .illustration");
  await expectNoNavigation(page, async () => {
    const box = await boxOf(illustration);
    await page.mouse.move(box.x + 20, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(box.x + 130, box.y + 70, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(120);
    expect(
      await page.evaluate(() => window.getSelection()?.toString().trim() ?? ""),
    ).toBe("");
  });

  const feature = page.locator(".feature");
  await expectNoNavigation(page, async () => {
    const box = await boxOf(feature);
    // Bottom padding is blank, non-selectable whitespace inside the card.
    await page.mouse.move(box.x + 30, box.y + box.height - 8);
    await page.mouse.down();
    await page.mouse.move(box.x + 95, box.y + box.height - 8, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(120);
    expect(
      await page.evaluate(() => window.getSelection()?.toString().trim() ?? ""),
    ).toBe("");
  });
});

// ── 3. Independent inner controls never trigger card navigation ──────────

test("category, tag and series links inside cards keep their own destinations", async ({
  page,
}) => {
  await installNavTracker(page);

  await gotoReady(page, "/");
  const featureMeta = page.locator(".feature .meta a").first();
  await expect(featureMeta).toHaveAttribute(
    "href",
    "/topics/categories/ai-agents/",
  );
  await clickAndSwap(
    page,
    () => featureMeta.click(),
    "/topics/categories/ai-agents/",
  );

  await gotoReady(page, "/articles/");
  const reliableRow = page.locator(
    '.article-list .row[data-article-id="reliable-agents"]',
  );
  await clickAndSwap(
    page,
    () => reliableRow.locator(".meta a").first().click(),
    "/topics/categories/ai-agents/",
  );

  await gotoReady(page, "/articles/");
  const llmsTag = page.locator(
    '.article-list .row[data-article-id="reliable-agents"] .links a[href="/topics/tags/llms/"]',
  );
  await expect(llmsTag).toHaveText("#LLMs");
  await clickAndSwap(page, () => llmsTag.click(), "/topics/tags/llms/");

  await gotoReady(page, "/articles/");
  const seriesLink = page.locator(
    '.article-list .row[data-article-id="gradient-descent"] .links a[href="/series/neural-optimization/"]',
  );
  await clickAndSwap(page, () => seriesLink.click(), seriesDetail);
});

test("topics subcategory links and series CTA keep their own destinations", async ({
  page,
}) => {
  await installNavTracker(page);

  await gotoReady(page, "/topics/");
  const subcategory = page.locator(
    '.category-card[data-category="machine-learning"] .category-children a[href$="/optimization/"]',
  );
  await clickAndSwap(
    page,
    () => subcategory.click(),
    "/topics/categories/machine-learning/optimization/",
  );

  await gotoReady(page, "/series/");
  const cta = page.locator(".series-cta").first();
  await expect(cta).toContainText("Start reading");
  await expect(cta).toHaveAttribute("href", gradient);
  await clickAndSwap(page, () => cta.click(), gradient);
});

test("chapter completion label and checkbox toggle state without leaving the series page", async ({
  page,
}) => {
  await installNavTracker(page);
  await gotoReady(page, seriesDetail);

  const firstRow = page.locator('[data-chapter-row="gradient-descent"]');
  const secondRow = page.locator('[data-chapter-row="training-dynamics"]');
  const firstLabel = page.locator(".chapter-complete").first();
  const firstInput = page.locator(
    'input[data-chapter-complete="gradient-descent"]',
  );
  const secondInput = page.locator(
    'input[data-chapter-complete="training-dynamics"]',
  );

  await expect(firstRow).toHaveAttribute("data-completed", "false");
  await expect(firstInput).not.toBeChecked();
  await expectNoNavigation(page, () => firstLabel.click());
  await expect(firstRow).toHaveAttribute("data-completed", "true");
  await expect(firstInput).toBeChecked();
  await expect(page).toHaveURL(fullUrl(seriesDetail));

  await expect(secondRow).toHaveAttribute("data-completed", "false");
  await expect(secondInput).not.toBeChecked();
  await expectNoNavigation(page, () => secondInput.click());
  await expect(secondRow).toHaveAttribute("data-completed", "true");
  await expect(secondInput).toBeChecked();
  await expectNoNavigation(page, () => secondInput.click());
  await expect(secondRow).toHaveAttribute("data-completed", "false");
  await expect(secondInput).not.toBeChecked();
  await expect(page).toHaveURL(fullUrl(seriesDetail));

  // Only chapter one is complete, so the series CTA continues to chapter two.
  await gotoReady(page, "/series/");
  const cta = page.locator(".series-cta").first();
  await expect(cta).toContainText("Continue reading");
  await expect(cta).toHaveAttribute("href", training);
  await clickAndSwap(page, () => cta.click(), training);
});

// ── 4. Keyboard, modifier clicks, accessibility and multi-hop stability ──

test("navigable card containers add no tabindex or fake link role", async ({
  page,
}) => {
  await installNavTracker(page);
  const pages = [
    { origin: BASE_ORIGIN, route: "/" },
    { origin: DEV_ORIGIN, route: "/" },
    { origin: BASE_ORIGIN, route: "/articles/" },
    { origin: BASE_ORIGIN, route: "/topics/" },
    {
      origin: BASE_ORIGIN,
      route: "/topics/categories/llm-systems/inference/",
    },
    { origin: BASE_ORIGIN, route: "/series/" },
    { origin: BASE_ORIGIN, route: seriesDetail },
    { origin: BASE_ORIGIN, route: "/archive/" },
    { origin: BASE_ORIGIN, route: "/about/" },
  ];
  for (const item of pages) {
    await gotoReady(page, item.route, item.origin);
    const audit = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>("[data-navigable-card]"),
      ).map((card) => ({
        tag: card.tagName,
        cls: card.className,
        hasTabindex: card.hasAttribute("tabindex"),
        role: card.getAttribute("role"),
        tabindexAttributes: (card.outerHTML.match(/\btabindex\s*=/gi) ?? [])
          .length,
        linkRoles: card.querySelectorAll('[role="link"]').length,
        primaryCount: card.querySelectorAll("a[data-card-primary][href]").length,
      })),
    );
    expect(audit.length, `${item.origin}${item.route} has cards`).toBeGreaterThan(
      0,
    );
    for (const card of audit) {
      expect(
        card.hasTabindex,
        `${item.route} ${card.tag} container tabindex`,
      ).toBe(false);
      expect(card.role, `${item.route} ${card.tag} role`).not.toBe("link");
      expect(
        card.tabindexAttributes,
        `${item.route} ${card.tag} duplicate tabindex attributes`,
      ).toBe(0);
      expect(
        card.linkRoles,
        `${item.route} ${card.tag} fake link roles`,
      ).toBe(0);
      expect(
        card.primaryCount,
        `${item.route} ${card.tag} has exactly one primary link`,
      ).toBe(1);
    }
  }
});

async function focusPreviousFocusable(page: Page, selector: string) {
  const found = await page.evaluate((query) => {
    const target = document.querySelector<HTMLElement>(query);
    if (!target) return false;
    const focusable = Array.from(
      document.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        rect.width > 0 &&
        rect.height > 0 &&
        !element.hasAttribute("disabled") &&
        element.tabIndex >= 0
      );
    });
    const index = focusable.indexOf(target);
    if (index <= 0) return false;
    focusable[index - 1].focus();
    return true;
  }, selector);
  expect(found, `focusable predecessor for ${selector}`).toBe(true);
}

test("Tab reaches a card primary link and Enter navigates cleanly", async ({
  page,
  browserName,
}) => {
  await installNavTracker(page);
  // Option+Tab includes links in macOS WebKit's keyboard focus order.
  const tabKey =
    browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
  const cases = [
    { route: "/", selector: ".feature h2 a", expected: reliable },
    {
      route: "/articles/",
      selector: ".article-list .row h2 a",
      expected: reliable,
    },
  ] as const;
  for (const item of cases) {
    await gotoReady(page, item.route);
    await focusPreviousFocusable(page, item.selector);
    await page.keyboard.press(tabKey);
    const focused = await page.evaluate(
      (query) => !!document.activeElement?.matches(query),
      item.selector,
    );
    expect(focused, `${tabKey} lands on ${item.selector}`).toBe(true);
    const before = await navState(page);
    await page.keyboard.press("Enter");
    await expectSingleSwap(page, before, item.expected);
  }
});

test("primary link matches native modifier and middle clicks", async ({
  page,
  context,
  browserName,
}) => {
  await installNavTracker(page);
  const control = page.locator('.sectionHead a[href="/articles/"]');
  const primary = page.locator(".feature h2 a[data-card-primary]");
  const body = page.locator(".feature-text > p");
  const newTabModifier = process.platform === "darwin" ? "Meta" : "Control";
  const actions = ["Meta", "Control", "Shift", "Alt", "middle"] as const;

  async function observe(
    target: Locator,
    action: (typeof actions)[number],
    expected?: { openedTab: boolean; sameTabNavigated: boolean },
  ) {
    await gotoReady(page, "/");
    const before = await navState(page);
    const href = await target.getAttribute("href");
    if (target === primary) expect(href).toBe(reliable);
    if (target === control) expect(href).toBe("/articles/");
    const label = `${action} on ${target}`;

    // Native same-tab navigation replaces the document. Preserve the original
    // gesture audit across that load, including transient pressed states.
    await target.evaluate((element) => {
      sessionStorage.removeItem("cardAudit");
      const record = (event: string) => {
        sessionStorage.cardAudit = (sessionStorage.cardAudit ?? "") + event + " ";
      };
      const card = element.closest("[data-navigable-card]");
      if (card) {
        new MutationObserver((records) => {
          if (
            card.getAttribute("data-card-pressed") === "true" ||
            records.some((r) => r.oldValue === "true")
          ) record("pressed");
        }).observe(card, {
          attributeFilter: ["data-card-pressed"],
          attributeOldValue: true,
        });
      }
      document.addEventListener("astro:before-swap", () => record("swap"));
      for (const type of ["pointerdown", "mousedown", "click", "auxclick", "contextmenu"]) {
        document.addEventListener(
          type,
          (event) => {
            if (!(event.target instanceof Node && element.contains(event.target))) return;
            record(type);
            if (event.defaultPrevented) record("prevented");
          },
          true,
        );
      }
    });

    const tabs: Page[] = [];
    const onPage = (tab: Page) => tabs.push(tab);
    context.on("page", onPage);
    try {
      await target.click(
        action === "middle" ? { button: "middle" } : { modifiers: [action] },
      );
      const mustOpen =
        !!href &&
        (action === newTabModifier ||
          (action === "middle" && browserName === "chromium") ||
          expected?.openedTab === true);
      if (mustOpen) await expect.poll(() => tabs.length, { message: label }).toBe(1);
      if (expected?.sameTabNavigated && href) {
        await expect(page, label).toHaveURL(fullUrl(href));
      } else {
        await page.waitForTimeout(300);
      }
      await page.waitForLoadState("load");
      const audit = await page.evaluate(() =>
        (sessionStorage.getItem("cardAudit") ?? "").trim().split(" "),
      );
      expect(audit, label).toContain("pointerdown");
      expect(audit, label).not.toContain("pressed");
      expect(audit, label).not.toContain("prevented");
      expect(audit, label).not.toContain("swap");
      expect(tabs.length, label).toBeLessThanOrEqual(1);
      const openedTab = tabs.length === 1;
      const sameTabNavigated = page.url() !== fullUrl("/");
      if (openedTab || sameTabNavigated) {
        expect(href, label).toBeTruthy();
        if (openedTab) await expect(tabs[0]).toHaveURL(fullUrl(href!));
        if (sameTabNavigated) await expect(page).toHaveURL(fullUrl(href!));
      }
      if (!sameTabNavigated) expect(await navState(page), label).toEqual(before);
      if (mustOpen) expect(sameTabNavigated, label).toBe(false);
      return {
        openedTab,
        sameTabNavigated,
        contextmenuFired: audit.includes("contextmenu"),
      };
    } finally {
      context.off("page", onPage);
      for (const tab of tabs) await tab.close();
    }
  }

  for (const action of actions) {
    const native = await observe(control, action);
    expect(await observe(primary, action, native), action).toEqual(native);
    if (action === "Control" || action === "Meta") {
      expect(await observe(body, action), action).toMatchObject({
        openedTab: false,
        sameTabNavigated: false,
      });
    }
  }
});

test("multi-hop ClientRouter navigation fires exactly one swap per click", async ({
  page,
}) => {
  await installNavTracker(page);
  await gotoReady(page, "/");

  await clickAndSwap(
    page,
    () => page.locator('.sectionHead a[href="/articles/"]').first().click(),
    "/articles/",
  );
  const filters = page.locator("#article-filters");
  await expect(filters).toBeVisible();

  // Filtering by tag and sorting update the URL via replaceState, not a swap.
  const beforeFilter = await navState(page);
  await filters.locator('[data-tag="optimization"]').click();
  await expect(page).toHaveURL(fullUrl("/articles/?tags=optimization"));
  await page.waitForTimeout(150);
  let state = await navState(page);
  expect(state.loads - beforeFilter.loads).toBe(0);
  expect(state.swaps - beforeFilter.swaps).toBe(0);

  const sort = page.locator("#article-sort");
  await sort.click();
  const panel = page.locator(
    `.select-panel[role="listbox"][id="${await sort.getAttribute(
      "aria-controls",
    )}"]`,
  );
  await panel.locator('[role="option"][data-value="oldest"]').click();
  await expect(page).toHaveURL(
    fullUrl("/articles/?tags=optimization&sort=oldest"),
  );
  await page.waitForTimeout(150);
  state = await navState(page);
  expect(state.loads - beforeFilter.loads).toBe(0);
  expect(state.swaps - beforeFilter.swaps).toBe(0);

  const visibleIds = () =>
    page
      .locator(".article-list .row:visible")
      .evaluateAll((rows) =>
        rows.map((row) => row.getAttribute("data-article-id")),
      );
  expect(await visibleIds()).toEqual(["gradient-descent", "training-dynamics"]);

  await clickAndSwap(
    page,
    () =>
      page
        .locator(".article-list .row:visible")
        .first()
        .locator("p")
        .click(),
    gradient,
  );

  // Back restores the filtered, sorted list with one swap.
  const beforeBack = await navState(page);
  await page.goBack();
  await expectSingleSwap(
    page,
    beforeBack,
    "/articles/?tags=optimization&sort=oldest",
  );
  expect(await visibleIds()).toEqual(["gradient-descent", "training-dynamics"]);

  await clickAndSwap(
    page,
    () => page.locator('#nav a[href="/archive/"]').click(),
    "/archive/",
  );
  await clickAndSwap(
    page,
    () => page.locator(".archive-row").nth(1).locator("time").click(),
    training,
  );
  await clickAndSwap(
    page,
    () => page.locator('#nav a[href="/series/"]').click(),
    "/series/",
  );
  await clickAndSwap(
    page,
    () => page.locator(".series-path-body > p").first().click(),
    seriesDetail,
  );
  await clickAndSwap(
    page,
    () => page.locator(".chapter-card").first().locator("p").click(),
    gradient,
  );
});

// ── 5. Real touch context ────────────────────────────────────────────────

test("touch scroll and swipe drags do not navigate while a clean tap navigates once", async ({
  browser,
  browserName,
}) => {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  try {
    const page = await context.newPage();
    await installNavTracker(page);
    await page.goto(fullUrl("/"));
    await page.waitForFunction(() => (window.__cardNav?.loads ?? 0) >= 1);
    const description = page.locator(".feature-text > p");
    if (browserName === "chromium") {
      const client = await context.newCDPSession(page);
      const box = await boxOf(description);

      // Vertical touch scroll across the card body scrolls the page, not navigates.
      await page.evaluate(() => window.scrollTo(0, 0));
      await touchSwipe(
        client,
        page,
        { x: box.x + 40, y: box.y + 20 },
        { x: box.x + 40, y: box.y - 140 },
      );
      let state = await navState(page);
      expect(state.loads, "touch scroll fires no page-load").toBe(1);
      expect(state.swaps, "touch scroll fires no swap").toBe(0);
      expect(
        await page.evaluate(() => window.scrollY),
        "touch swipe actually scrolled the page",
      ).toBeGreaterThan(0);
      expect(await page.evaluate(() => location.pathname)).toBe("/");

      // A horizontal touch swipe drag across the card body also never navigates.
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(150);
      await touchSwipe(
        client,
        page,
        { x: box.x + 30, y: box.y + 20 },
        { x: box.x + 230, y: box.y + 20 },
      );
      state = await navState(page);
      expect(state.loads, "touch swipe fires no page-load").toBe(1);
      expect(state.swaps, "touch swipe fires no swap").toBe(0);
      expect(await page.evaluate(() => location.pathname)).toBe("/");
    }

    // A clean touch tap on the card body navigates exactly once.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    const tapBox = await boxOf(description);
    const before = await navState(page);
    await page.touchscreen.tap(
      tapBox.x + tapBox.width / 2,
      tapBox.y + tapBox.height / 2,
    );
    await expectSingleSwap(page, before, reliable);
  } finally {
    await context.close();
  }
});

// ── 6. Visual geometry, responsive layout and motion stability ───────────

test("home cards never scale on press and the secondary card never lifts on hover", async ({
  page,
}) => {
  await gotoReady(page, "/");
  const feature = page.locator(".feature");
  const description = feature.locator(".feature-text > p");
  await description.hover();
  await settle(page);
  const box = await boxOf(description);
  await page.mouse.move(box.x + 12, box.y + 12);
  await page.mouse.down();
  await expect(feature).toHaveAttribute("data-card-pressed", "true");
  const pressed = await transformOf(feature);
  expect(Math.abs(pressed.a - 1)).toBeLessThan(0.01);
  expect(Math.abs(pressed.d - 1)).toBeLessThan(0.01);
  expect(pressed.raw).not.toMatch(/scale/i);
  // Cross the drag threshold to cancel the press instead of navigating.
  await page.mouse.move(box.x + 40, box.y + 12, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  await expect(page).toHaveURL(fullUrl("/"));

  await gotoReady(page, "/", DEV_ORIGIN);
  const secondary = page.locator(".feature-secondary article").first();
  await expect(secondary).toHaveCount(1);
  const secondaryDescription = secondary.locator(".feature-secondary-desc");
  await secondaryDescription.hover();
  await settle(page);
  const hover = await transformOf(secondary);
  expect(
    hover.raw === "none" ||
      (Math.abs(hover.a - 1) < 0.01 &&
        Math.abs(hover.d - 1) < 0.01 &&
        Math.abs(hover.e) < 0.01 &&
        Math.abs(hover.f) < 0.01),
    "secondary card does not lift on hover",
  ).toBe(true);

  const secondaryBox = await boxOf(secondaryDescription);
  await page.mouse.move(secondaryBox.x + 12, secondaryBox.y + 12);
  await page.mouse.down();
  await expect(secondary).toHaveAttribute("data-card-pressed", "true");
  const pressedSecondary = await transformOf(secondary);
  expect(Math.abs(pressedSecondary.a - 1)).toBeLessThan(0.01);
  expect(Math.abs(pressedSecondary.d - 1)).toBeLessThan(0.01);
  expect(pressedSecondary.raw).not.toMatch(/scale/i);
  await page.mouse.move(secondaryBox.x + 40, secondaryBox.y + 12, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  await expect(page).toHaveURL(fullUrl("/", DEV_ORIGIN));
});

test("series path card switches from horizontal desktop to stacked mobile with concise bilingual progress", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(fullUrl("/series/"));
  await page.evaluate(() => document.fonts.ready);
  const card = page.locator(
    '.series-path-card[data-series-id="neural-optimization"]',
  );
  await expect(card).toHaveCount(1);

  const desktop = await card.evaluate((element) => {
    const layout = element.querySelector<HTMLElement>(".series-path-layout")!;
    const art = element.querySelector<HTMLElement>(".series-path-art")!;
    const content = element.querySelector<HTMLElement>(".series-path-content")!;
    const cardBox = element.getBoundingClientRect();
    const artBox = art.getBoundingClientRect();
    const contentBox = content.getBoundingClientRect();
    return {
      cardWidth: cardBox.width,
      cardHeight: cardBox.height,
      display: getComputedStyle(layout).display,
      columns: getComputedStyle(layout)
        .gridTemplateColumns.split(" ")
        .filter(Boolean).length,
      artRight: artBox.right,
      contentLeft: contentBox.left,
      artTop: artBox.top,
      artBottom: artBox.bottom,
      contentTop: contentBox.top,
      contentBottom: contentBox.bottom,
    };
  });
  expect(desktop.cardWidth).toBeGreaterThanOrEqual(36 * 16);
  expect(desktop.display).toBe("grid");
  expect(desktop.columns).toBe(2);
  expect(desktop.artRight).toBeLessThanOrEqual(desktop.contentLeft + 1);
  expect(desktop.artBottom).toBeGreaterThan(desktop.contentTop);
  expect(desktop.contentBottom).toBeGreaterThan(desktop.artTop);
  expect(desktop.cardHeight).toBeLessThan(320);

  await expect(card.locator(".series-path-meta")).toContainText("2 chapters");
  await expect(card.locator(".series-progress-label")).toHaveText(
    "0 / 2 completed",
  );
  const enText = await card.innerText();
  expect(enText.match(/2 chapters/g) ?? []).toHaveLength(1);
  expect(enText).not.toContain("共");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.fonts.ready);
  const mobile = await card.evaluate((element) => {
    const layout = element.querySelector<HTMLElement>(".series-path-layout")!;
    const art = element.querySelector<HTMLElement>(".series-path-art")!;
    const content = element.querySelector<HTMLElement>(".series-path-content")!;
    const artBox = art.getBoundingClientRect();
    const contentBox = content.getBoundingClientRect();
    return {
      display: getComputedStyle(layout).display,
      artBottom: artBox.bottom,
      contentTop: contentBox.top,
      overflow:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    };
  });
  expect(mobile.display).toBe("block");
  expect(mobile.artBottom).toBeLessThanOrEqual(mobile.contentTop + 1);
  expect(mobile.overflow).toBe(0);

  // Chinese progress copy stays concise: "2 章" and "已完成 0 / 2 章", never "共 2 章".
  await page.evaluate(() => localStorage.setItem("locale", "zh-CN"));
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  const zhCard = page.locator(
    '.series-path-card[data-series-id="neural-optimization"]',
  );
  await expect(zhCard.locator(".series-path-meta")).toContainText("2 章");
  await expect(zhCard.locator(".series-progress-label")).toHaveText(
    "已完成 0 / 2 章",
  );
  const zhText = await zhCard.innerText();
  expect(zhText).not.toContain("共");
  expect(zhText).not.toContain("共 2 章");
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBe(0);
});

test("archive rows keep straight inter-row dividers and center the timeline dot on the first line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(fullUrl("/"));
  await applyPreferences(page, {
    locale: "en",
    theme: "light",
    fontScale: 1.25,
    layouts: {},
  });
  await page.goto(fullUrl("/archive/"));
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue("--font-scale")
        .trim(),
    ),
  ).toBe("1.25");

  const rows = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>(".archive-row")).map(
      (row, index) => {
        const rowBox = row.getBoundingClientRect();
        const style = getComputedStyle(row);
        const after = getComputedStyle(row, "::after");
        const before = getComputedStyle(row, "::before");
        const dotCenter =
          rowBox.top + parseFloat(before.top) + parseFloat(before.height) / 2;
        const time = row.querySelector("time")!;
        const anchor = row.querySelector<HTMLAnchorElement>(
          ".archive-row-title a",
        )!;
        const rectsOf = (element: Element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return Array.from(range.getClientRects()).map((rect) => ({
            top: rect.top,
            bottom: rect.bottom,
            height: rect.height,
            center: rect.top + rect.height / 2,
          }));
        };
        return {
          index,
          isFirstInList: row.parentElement?.firstElementChild === row,
          borderTopWidth: style.borderTopWidth,
          afterContent: after.content,
          afterRadius: after.borderRadius,
          afterHeight: after.height,
          titleFontSize: parseFloat(getComputedStyle(anchor).fontSize),
          dotCenter,
          timeLines: rectsOf(time),
          titleLines: rectsOf(anchor),
        };
      },
    ),
  );
  expect(rows).toHaveLength(4);
  for (const row of rows) {
    expect(row.titleFontSize, `row ${row.index} scales with --font-scale`).toBeGreaterThanOrEqual(18.5);
    expect(row.borderTopWidth, `row ${row.index} border-top`).toBe("0px");
    if (row.isFirstInList) {
      expect(
        row.afterContent,
        `row ${row.index} first child has no divider`,
      ).toBe("none");
    } else {
      expect(
        row.afterContent,
        `row ${row.index} divider exists`,
      ).not.toBe("none");
      expect(row.afterRadius, `row ${row.index} divider radius`).toBe("0px");
      expect(row.afterHeight, `row ${row.index} divider height`).toBe("1px");
    }
    expect(row.timeLines.length).toBeGreaterThan(0);
    expect(row.titleLines.length).toBeGreaterThan(0);
    const timeFirst = row.timeLines[0];
    const titleFirst = row.titleLines[0];
    expect(
      Math.abs(row.dotCenter - timeFirst.center),
      `row ${row.index} dot vs date line 1`,
    ).toBeLessThanOrEqual(1.5);
    expect(
      Math.abs(row.dotCenter - titleFirst.center),
      `row ${row.index} dot vs title line 1`,
    ).toBeLessThanOrEqual(1.5);
    expect(row.dotCenter).toBeGreaterThanOrEqual(titleFirst.top);
    expect(row.dotCenter).toBeLessThanOrEqual(titleFirst.bottom);
  }

  const multiline = rows.filter((row) => row.titleLines.length > 1);
  expect(
    multiline.length,
    "at least one multi-line title at 390px with fontScale 1.25",
  ).toBeGreaterThan(0);
  for (const row of multiline) {
    const first = row.titleLines[0];
    const second = row.titleLines[1];
    expect(
      row.dotCenter,
      `row ${row.index} dot stays on line 1, not stranded below it`,
    ).toBeLessThan(second.top);
    expect(row.dotCenter).toBeGreaterThan(first.top);
    expect(row.dotCenter).toBeLessThan(first.bottom);
  }
});

test("explorer facets keep stable weights, solid hairline, bookmark copy and visual hint state", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(fullUrl("/articles/"));
  const filters = page.locator("#article-filters");
  await expect(filters).toBeVisible();
  await page.waitForSelector("#article-filters:not([hidden])");

  // The expand control uses a solid hairline, never a dashed border.
  const tagsMore = filters.locator(".tags-more");
  const tagsMoreStyle = await tagsMore.evaluate((element) => {
    const css = getComputedStyle(element);
    return {
      borderTopStyle: css.borderTopStyle,
      borderTopWidth: css.borderTopWidth,
      borderTopColor: css.borderTopColor,
      borderRightStyle: css.borderRightStyle,
    };
  });
  expect(tagsMoreStyle.borderTopStyle).toBe("solid");
  expect(tagsMoreStyle.borderTopWidth).toBe("1px");
  expect(tagsMoreStyle.borderRightStyle).toBe("solid");
  expect(tagsMoreStyle.borderTopColor).toBe(
    await tokenColor(page, "border-hairline"),
  );

  const weights = await filters
    .locator(".facet-tabs button, .tag-chips button")
    .evaluateAll((buttons) =>
      buttons.map((button) => getComputedStyle(button).fontWeight),
    );
  expect(new Set(weights)).toEqual(new Set(["550"]));

  // The hint is visually hidden at 0 tags and visible with >= 1 tag.
  const hint = filters.locator(".facet-hint");
  expect(await hint.getAttribute("data-visual")).toBe("hidden");
  const hiddenHint = await hint.evaluate((element) => {
    const css = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    return { clipPath: css.clipPath, width: box.width, height: box.height };
  });
  expect(hiddenHint.clipPath).toBe("inset(50%)");
  expect(hiddenHint.width).toBeLessThanOrEqual(1);
  expect(hiddenHint.height).toBeLessThanOrEqual(1);
  await expect(hint).toHaveText("Matches all selected tags");

  // Category tab toggle keeps 550 weight and shifts width by 0px.
  const category = filters.locator('[data-category="machine-learning"]');
  const categoryBefore = await buttonMetrics(category);
  await category.click();
  await expect(category).toHaveAttribute("aria-pressed", "true");
  const categoryAfter = await buttonMetrics(category);
  expect(categoryAfter.weight).toBe("550");
  expect(
    Math.abs(categoryAfter.width - categoryBefore.width),
    "category tab width shift",
  ).toBeLessThanOrEqual(0.01);
  await filters.locator('[data-category=""]').click();
  await expect(filters.locator('[data-category=""]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Tag chip toggle keeps 550 weight, shifts width by 0px and reveals the hint.
  const tag = filters.locator('[data-tag="optimization"]');
  const tagBefore = await buttonMetrics(tag);
  await tag.click();
  await expect(tag).toHaveAttribute("aria-pressed", "true");
  const tagAfter = await buttonMetrics(tag);
  expect(tagAfter.weight).toBe("550");
  expect(
    Math.abs(tagAfter.width - tagBefore.width),
    "tag chip width shift",
  ).toBeLessThanOrEqual(0.01);
  expect(await hint.getAttribute("data-visual")).toBeNull();
  const visibleHint = await hint.evaluate((element) => {
    const css = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    return { clipPath: css.clipPath, width: box.width, height: box.height };
  });
  expect(visibleHint.clipPath).toBe("none");
  expect(visibleHint.width).toBeGreaterThan(10);
  expect(visibleHint.height).toBeGreaterThan(5);

  await tag.click();
  await expect(tag).toHaveAttribute("aria-pressed", "false");
  expect(await hint.getAttribute("data-visual")).toBe("hidden");

  // Saved-only control copy resolves in both languages.
  const bookmarked = filters.locator("[data-bookmarked]");
  await expect(bookmarked).toContainText("Saved only");
  await switchLanguage(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(bookmarked).toContainText("仅显示收藏");
  await expect(hint).toHaveText("匹配所有已选标签");
});

// ── 7. Zero horizontal overflow matrix ───────────────────────────────────

for (const width of [320, 390, 768, 1440] as const) {
  test(`card surfaces stay inside the viewport at ${width}px across themes and locales`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
    await page.goto(fullUrl("/"));
    for (const locale of ["en", "zh-CN"] as const) {
      for (const theme of ["light", "dark"] as const) {
        await applyPreferences(page, {
          locale,
          theme,
          fontScale: 1,
          layouts: {},
        });
        for (const route of overflowRoutes) {
          await page.goto(fullUrl(route));
          const metrics = await expectNoHorizontalOverflow(
            page,
            `${width}px ${locale} ${theme} ${route}`,
          );
          expect(metrics.lang).toBe(locale);
          expect(metrics.theme).toBe(theme);
          expect(metrics.fontScale).toBe("1");
        }
      }
    }
  });

  test(`card surfaces stay inside the viewport at ${width}px with custom widths and largest font scale`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
    await page.goto(fullUrl("/"));
    for (const locale of ["en", "zh-CN"] as const) {
      for (const theme of ["light", "dark"] as const) {
        await applyPreferences(page, {
          locale,
          theme,
          fontScale: 1.3,
          layouts: customLayouts,
        });
        for (const route of overflowRoutes) {
          await page.goto(fullUrl(route));
          const metrics = await expectNoHorizontalOverflow(
            page,
            `${width}px ${locale} ${theme} fontScale=1.3 ${route}`,
          );
          expect(metrics.lang).toBe(locale);
          expect(metrics.theme).toBe(theme);
          expect(metrics.width).toBe("custom");
          expect(metrics.fontScale).toBe("1.3");
        }
      }
    }
  });
}

test("multitouch hold or blur blocks headline clicks and desktop row press uses ::before only", async ({
  page,
}) => {
  await installNavTracker(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoReady(page, "/");

  // 1. Holding a touch pointer on H1 while clicking the primary headline must not navigate.
  const start = await navState(page);
  await page.evaluate(() => {
    const h1 = document.querySelector("h1")!;
    h1.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        pointerId: 77,
        pointerType: "touch",
        button: 0,
      }),
    );
  });
  await page.locator(".feature h2 a").click();
  await page.waitForTimeout(250);
  await expect(page).toHaveURL(fullUrl("/"));
  expect((await navState(page)).swaps).toBe(start.swaps);
  await page.evaluate(() => {
    document.querySelector("h1")!.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        pointerId: 77,
        pointerType: "touch",
        button: 0,
      }),
    );
  });

  // 2. Window blur mid-gesture cancels a following headline click.
  const link = page.locator(".feature h2 a");
  const linkBox = await boxOf(link);
  await page.mouse.move(linkBox.x + 20, linkBox.y + linkBox.height / 2);
  await page.mouse.down();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.mouse.up();
  await page.waitForTimeout(250);
  await expect(page).toHaveURL(fullUrl("/"));
  expect((await navState(page)).swaps).toBe(start.swaps);

  // 3. Desktop row press paints ONLY ::before (no stacked double wash on .row).
  for (const [route, selector] of [
    ["/", ".columns section .row"],
    ["/articles/", ".narrow .article-list .row"],
  ] as const) {
    await gotoReady(page, route);
    const row = page.locator(selector).first();
    const pBox = await boxOf(row.locator("p"));
    await page.mouse.move(pBox.x + 12, pBox.y + 8);
    await page.mouse.down();
    await expect(row).toHaveAttribute("data-card-pressed", "true");
    await expect
      .poll(() =>
        row.evaluate((el) => ({
          rowBg: getComputedStyle(el).backgroundColor,
          beforeOpacity: getComputedStyle(el, "::before").opacity,
          beforeBg: getComputedStyle(el, "::before").backgroundColor,
        })),
      )
      .toEqual(
        expect.objectContaining({
          rowBg: "rgba(0, 0, 0, 0)",
          beforeOpacity: "1",
        }),
      );
    const pressPaint = await row.evaluate((el) => ({
      rowBg: getComputedStyle(el).backgroundColor,
      beforeBg: getComputedStyle(el, "::before").backgroundColor,
    }));
    expect(pressPaint.rowBg, `${route} pressed .row bg stays transparent`).toBe(
      "rgba(0, 0, 0, 0)",
    );
    expect(pressPaint.beforeBg).not.toBe("rgba(0, 0, 0, 0)");
    await page.mouse.move(2, 2);
    await page.mouse.up();
  }
});

const scrollRevealSelector =
  '.series-path-card, .category-card, section.related > a, main[data-layout="home"] .row';
const scrollRevealRoutes = [
  "/",
  "/topics/",
  "/series/",
  reliable,
] as const;
const scrollRevealViewports = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;

test("scroll reveal never hides or marks above-the-fold cards on initial load", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const viewport of scrollRevealViewports) {
    await page.setViewportSize(viewport);
    for (const route of scrollRevealRoutes) {
      await page.goto(fullUrl(route));
      await page.waitForFunction(() => {
        const tracker = window.__cardNav;
        return !tracker || tracker.loads >= 1;
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      const items = await page.evaluate((selector) => {
        return Array.from(
          document.querySelectorAll<HTMLElement>(selector),
        ).map((el) => ({
          top: el.getBoundingClientRect().top,
          scrollY: window.scrollY,
          opacity: getComputedStyle(el).opacity,
          reveal: el.dataset.scrollReveal ?? null,
        }));
      }, scrollRevealSelector);

      expect(items.length, `${route} at ${viewport.width}px has cards`).toBeGreaterThan(0);
      for (const item of items) {
        expect(item.scrollY).toBe(0);
        if (item.top < viewport.height) {
          expect(
            item.reveal,
            `${route} ${viewport.width}px card at top=${item.top} is not pending`,
          ).toBeNull();
          expect(
            item.opacity,
            `${route} ${viewport.width}px card at top=${item.top} opacity`,
          ).toBe("1");
        }
        if (item.reveal === "pending") {
          expect(
            item.top,
            `${route} ${viewport.width}px pending card is strictly below fold`,
          ).toBeGreaterThanOrEqual(viewport.height);
        }
      }
    }
  }
});

test("scroll reveal never runs under reduced motion", async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const viewport of scrollRevealViewports) {
    await page.setViewportSize(viewport);
    for (const route of scrollRevealRoutes) {
      await page.goto(fullUrl(route));
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      const state = await page.evaluate((selector) => {
        const marked = document.querySelectorAll("[data-scroll-reveal]").length;
        const cards = Array.from(
          document.querySelectorAll<HTMLElement>(selector),
        ).map((el) => {
          const cs = getComputedStyle(el);
          return { animationName: cs.animationName, opacity: cs.opacity };
        });
        return { marked, cards };
      }, scrollRevealSelector);

      expect(
        state.marked,
        `${route} at ${viewport.width}px has no scroll-reveal attribute under reduce`,
      ).toBe(0);
      expect(state.cards.length).toBeGreaterThan(0);
      for (const card of state.cards) {
        expect(card.animationName).toBe("none");
        expect(card.opacity).toBe("1");
      }
    }
  }
});

async function openRevealPage(page: Page, height = 520) {
  await page.setViewportSize({ width: 1440, height });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await gotoReady(page, "/");
  await page.evaluate(() => document.fonts.ready);
  const first = page.locator("main .row").first();
  await expect(first).toHaveAttribute("data-scroll-reveal", "pending");
  return first;
}

async function expectRevealed(card: Locator) {
  await expect(card).not.toHaveAttribute("data-scroll-reveal");
  await expect(card).toHaveCSS("opacity", "1");
  await expect(card).toHaveCSS("animation-name", "none");
}

test("a fully visible short card keeps fading until cover 22%", async ({ page }) => {
  const card = await openRevealPage(page, 680);
  await card.evaluate(async (el) => {
    // Correct for the animation's live translate and integer scroll positions.
    for (let i = 0; i < 2; i++) {
      window.scrollBy({
        top: Math.ceil(el.getBoundingClientRect().bottom - innerHeight),
        behavior: "instant",
      });
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    }
  });
  const entry = await card.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return {
      bottomGap: innerHeight - rect.bottom,
      cover: (innerHeight - rect.top) / (innerHeight + rect.height),
      remaining: document.documentElement.scrollHeight - scrollY - innerHeight,
      opacity: Number(getComputedStyle(el).opacity),
    };
  });
  expect(entry.bottomGap).toBeGreaterThanOrEqual(0);
  expect(entry.bottomGap).toBeLessThan(1.1);
  expect(entry.cover).toBeLessThan(0.22);
  expect(entry.remaining).toBeGreaterThan(2);
  await expect(card).toHaveAttribute("data-scroll-reveal", "pending");
  expect(entry.opacity).toBeGreaterThan(0.01);
  expect(entry.opacity).toBeLessThan(1);
  await card.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const end = innerHeight - 0.22 * (innerHeight + rect.height);
    window.scrollBy({ top: rect.top - end + 1, behavior: "instant" });
  });
  await expectRevealed(card);
});

test("a last card that cannot reach cover 22% settles at the page end", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 1900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await gotoReady(page, "/");
  await page.evaluate(() => document.fonts.ready);
  const last = page.locator("main .row").last();
  await expect(last).toHaveAttribute("data-scroll-reveal", "pending");
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await expectRevealed(last);
  await expect(last).toBeInViewport();
  expect(await last.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return (innerHeight - rect.top) / (innerHeight + rect.height);
  })).toBeLessThan(0.22);
});

test("selecting text during entry settles the pending card without scrolling", async ({ page }) => {
  const card = await openRevealPage(page);
  await card.evaluate((el) => window.scrollBy({
    top: el.getBoundingClientRect().top - innerHeight + 128,
    behavior: "instant",
  }));
  await expect.poll(() => card.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(1);
  await expect(card).toHaveAttribute("data-scroll-reveal", "pending");
  const before = await page.evaluate(() => scrollY);
  // Only the first line is in view. Avoid locator auto-scrolling the rest into view.
  const line = (await card.locator("p").boundingBox())!;
  await page.mouse.move(line.x + 3, line.y + 12);
  await page.mouse.down();
  await page.mouse.move(line.x + 110, line.y + 12, { steps: 8 });
  await page.mouse.up();
  expect(await card.evaluate((el) => {
    const selection = document.getSelection();
    return selection?.containsNode(el, true) && !!selection.toString().trim();
  })).toBe(true);
  expect(await page.evaluate(() => scrollY)).toBe(before);
  await expectRevealed(card);
});

test("scroll reveal settles permanently after viewing and jumping past cards", async ({ page }) => {
  const first = await openRevealPage(page);
  await expect(first).toHaveCSS("animation-name", "journal-scroll-reveal");
  await expect(first).toHaveCSS("animation-timeline", "view()");
  await expect(first).toHaveCSS("opacity", "1");
  await first.evaluate((el) => window.scrollBy({
    top: el.getBoundingClientRect().top - innerHeight * 0.9,
    behavior: "instant",
  }));
  await expect.poll(() => first.evaluate((el) => {
    const opacity = Number(getComputedStyle(el).opacity);
    return opacity > 0.01 && opacity < 1;
  })).toBe(true);
  await first.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await expectRevealed(first);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.evaluate(() => document.dispatchEvent(new Event("astro:page-load")));
  await expectRevealed(first);
  await expect(page.locator("main .row").last()).toHaveAttribute("data-scroll-reveal", "pending");
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await expect(page.locator("[data-scroll-reveal]")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(page.locator("[data-scroll-reveal]")).toHaveCount(0);
  await expectRevealed(first);
});

test("Tab into an offscreen card exposes it synchronously and settles the reveal", async ({ page }) => {
  const first = await openRevealPage(page);
  await first.evaluate((el) => {
    const previous = document.createElement("button");
    previous.textContent = "Before card";
    el.before(previous);
    previous.focus({ preventScroll: true });
    el.addEventListener("focusin", () => {
      el.dataset.opacityAtFocus = getComputedStyle(el).opacity;
    }, { once: true });
  });
  await expect(first).toHaveAttribute("data-scroll-reveal", "pending");
  await page.keyboard.press("Tab");
  await expect(first.locator("a").first()).toBeFocused();
  await expect(first).toHaveAttribute("data-opacity-at-focus", "1");
  await expectRevealed(first);
});

test("hash targets, live reduced motion and print clear pending reveals", async ({ page }) => {
  const first = await openRevealPage(page);
  await first.evaluate((el) => window.scrollBy({
    top: el.getBoundingClientRect().top - innerHeight + 90,
    behavior: "instant",
  }));
  await expect.poll(() => first.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(1);
  // Sample in the same task, before hashchange removes the pending marker.
  const targeted = await first.evaluate((el) => {
    const heading = el.querySelector("h3")!;
    heading.id = "reveal-heading";
    location.hash = heading.id;
    const css = getComputedStyle(el);
    return {
      targeted: heading.matches(":target"),
      focused: el.matches(":focus-within"),
      pending: el.dataset.scrollReveal,
      opacity: css.opacity,
      animation: css.animationName,
      translate: css.translate,
    };
  });
  expect(targeted).toEqual({
    targeted: true,
    focused: false,
    pending: "pending",
    opacity: "1",
    animation: "none",
    translate: "none",
  });
  await expectRevealed(first);
  await openRevealPage(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("[data-scroll-reveal]")).toHaveCount(0);
  await openRevealPage(page);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator("[data-scroll-reveal]")).toHaveCount(0);
  await openRevealPage(page);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("[data-scroll-reveal]")).toHaveCount(0);
});

test("ClientRouter restores viewed cards at full opacity on Back and Forward", async ({ page }) => {
  await installNavTracker(page);
  await openRevealPage(page);
  const row = page.locator('main .row[data-article-id="llm-inference"]');
  await expect(row).toHaveAttribute("data-scroll-reveal", "pending");
  await row.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await expectRevealed(row);
  const primary = row.locator("[data-card-primary]");
  await expect(primary).toHaveAttribute("href", llm);
  await clickAndSwap(page, () => primary.click(), llm);
  const related = page.locator("section.related > a");
  await expect(related).toHaveAttribute("href", reliable);
  await related.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await expectRevealed(related);
  await clickAndSwap(page, async () => { await page.goBack(); }, "/");
  await expect(row).toBeInViewport();
  await expectRevealed(row);
  await clickAndSwap(page, async () => { await page.goForward(); }, llm);
  await expect(related).toBeInViewport();
  await expectRevealed(related);
});
