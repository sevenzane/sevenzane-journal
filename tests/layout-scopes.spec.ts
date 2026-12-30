import { test, expect, type Page } from "@playwright/test";

const routes = {
  home: "/",
  articles: "/articles/",
  topics: "/topics/",
  series: "/series/",
  archive: "/archive/",
  about: "/about/",
  reader: "/articles/gradient-descent/",
} as const;
const scopes = Object.keys(routes) as (keyof typeof routes)[];

async function clearPrefs(page: Page) {
  await page.goto("/");
  await page.evaluate(() => { localStorage.removeItem("sz:user-prefs:v1"); localStorage.removeItem("reading-prefs"); });
}

async function prefs(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("sz:user-prefs:v1") || "null"));
}
async function chooseWidth(page: Page, width: string) {
  await page.click("#reading-toggle");
  await page.locator(`[data-mode-width="${width}"]`).click();
  await page.keyboard.press("Escape");
}

test.describe("scoped layout preferences", () => {
  test("24px edge strips stay outside the column and ignore touch pointerdown", async ({ page }) => {
    await page.setViewportSize({ width: 1728, height: 900 });
    for (const route of [routes.home, routes.reader]) {
      await page.goto(route);
      const edges = page.locator("[data-layout-edge]:visible");
      await expect(edges).toHaveCount(2);
      for (const edge of await edges.all()) {
        await expect(edge).toHaveCSS("cursor", "col-resize");
        const geometry = await edge.evaluate((handle) => {
          const box = handle.getBoundingClientRect();
          const column = handle.parentElement!.getBoundingClientRect();
          const splitter = document.getElementById("sidebar-resize")!.getBoundingClientRect();
          const event = new PointerEvent("pointerdown", {
            cancelable: true, bubbles: true, pointerType: "touch", isPrimary: true, button: 0,
          });
          handle.dispatchEvent(event);
          return {
            width: box.width,
            coversProse: box.left < column.right && box.right > column.left,
            overlapsSplitter: box.left < splitter.right && box.right > splitter.left,
            hit: document.elementFromPoint(box.left + box.width / 2, box.top + 200) === handle,
            prevented: event.defaultPrevented,
            dragging: !!document.querySelector("[data-dragging], [data-resizing-reader], [data-resizing-layout]"),
          };
        });
        expect(geometry, route).toEqual({
          width: 24, coversProse: false, overlapsSplitter: false, hit: true, prevented: false, dragging: false,
        });
      }
    }
  });

  test.describe("touch screens", () => {
    test.use({ hasTouch: true });
    test("edge strips leave native scrolling available", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      for (const route of [routes.home, routes.reader]) {
        await page.goto(route);
        const edge = page.locator('[data-layout-edge="right"]');
        await expect(edge).toBeVisible();
        await expect(edge).toHaveCSS("touch-action", "auto");
        await expect(edge).toHaveCSS("pointer-events", "none");
      }
    });
  });

  test("all seven scopes persist independently and reader is shared by articles", async ({ page }) => {
    await clearPrefs(page);
    await page.goto(routes.home);
    await chooseWidth(page, "narrow");
    await page.goto(routes.articles);
    await chooseWidth(page, "wide");
    for (const scope of ["topics", "series", "archive", "about"] as const) {
      await page.goto(routes[scope]);
      await chooseWidth(page, "narrow");
    }
    await page.goto(routes.reader);
    await chooseWidth(page, "wide");
    const saved = await prefs(page);
    expect(Object.fromEntries(scopes.map((scope) => [scope, saved.layouts[scope].width]))).toEqual({
      home: "narrow", articles: "wide", topics: "narrow", series: "narrow", archive: "narrow", about: "narrow", reader: "wide",
    });
    await page.goto("/articles/training-dynamics/");
    await expect(page.locator("html")).toHaveAttribute("data-width", "wide");
  });

  test("migrates legacy custom and Full values and ignores corrupt legacy JSON", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => localStorage.setItem("reading-prefs", JSON.stringify({ width: "custom", measure: 800, fontScale: 1.1, leading: 1.9 })));
    await page.goto(routes.reader);
    await expect(page.locator("html")).toHaveAttribute("data-width", "custom");
    await page.click("#reading-toggle");
    await page.locator("#readerMeasure").press("ArrowRight");
    expect((await prefs(page)).layouts.reader.measure).toBe(820);
    await page.evaluate(() => {
      localStorage.removeItem("sz:user-prefs:v1");
      localStorage.setItem("reading-prefs", JSON.stringify({ width: "full", measure: 1080 }));
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-width", "full");
    await page.evaluate(() => localStorage.setItem("reading-prefs", "{"));
    await page.evaluate(() => localStorage.removeItem("sz:user-prefs:v1"));
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-width", "medium");
  });

  test("Full remains semantic through resize and sidebar changes, then exits on first inward step", async ({ page }) => {
    await clearPrefs(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(routes.reader);
    await chooseWidth(page, "full");
    const width = () => page.locator(".reader article").evaluate((el) => el.getBoundingClientRect().width);
    // Full fills whatever space is available but never widens past the
    // preferred reader maximum.
    const fill = await page.evaluate(() => {
      const column = document.querySelector(".page-column")!;
      const aside = document.querySelector("aside.toc")!;
      const gap = parseFloat(getComputedStyle(document.querySelector(".reader")!).columnGap);
      return {
        article: Math.round(document.querySelector(".reader article")!.getBoundingClientRect().width),
        available: Math.floor(column.clientWidth - 24 - Math.ceil(aside.getBoundingClientRect().width) - gap),
      };
    });
    expect(fill.article).toBeLessThanOrEqual(1080);
    expect(Math.abs(fill.article - fill.available), "Full fills the available space").toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.locator("html")).toHaveAttribute("data-width", "full");
    await page.click("#sidebar-toggle");
    await expect(page.locator("html")).toHaveAttribute("data-width", "full");
    await page.locator(".page-column").evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((a) => a.finished));
    });
    await page.waitForTimeout(250);
    // Dragging inward from Full shrinks the column immediately on the first
    // step, and a drag that returns to its origin keeps the Full preference.
    const edge = page.locator('[data-reader-edge="right"]');
    const box = (await edge.boundingBox())!;
    const x = Math.round(box.x + box.width / 2);
    const y = Math.max(160, Math.round(box.y) + 120);
    const atDragStart = await width();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 10, y);
    await expect.poll(width).toBeLessThan(atDragStart);
    await page.mouse.move(x, y);
    await page.mouse.up();
    await expect(page.locator("html")).toHaveAttribute("data-width", "full");
    expect((await prefs(page)).layouts.reader).toMatchObject({ width: "full", measure: 1080 });
    await edge.focus();
    await edge.press("ArrowLeft");
    await expect(page.locator("html")).not.toHaveAttribute("data-width", "full");
    const stored = (await prefs(page)).layouts.reader;
    expect((stored.measure - 560) % 20, "measure stays on the preference grid").toBe(0);
    expect(stored.measure).toBeLessThanOrEqual(Math.floor(atDragStart));
    await expect.poll(width).toBe(stored.measure);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  test("non-reader handles support keyboard reset and are hidden on mobile", async ({ page }) => {
    await clearPrefs(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    // Collapse the dock before first paint so the home measure renders
    // unconstrained and the first keyboard step visibly shrinks the column.
    await page.evaluate(() => localStorage.setItem("sidebar-collapsed", "true"));
    await page.goto(routes.home);
    const right = page.locator('.layout-edge[data-layout-edge="right"]');
    await expect(right).toBeVisible();
    await right.focus();
    const before = Number(await right.getAttribute("aria-valuenow"));
    await right.press("ArrowLeft");
    await expect.poll(async () => Number(await right.getAttribute("aria-valuenow"))).toBeLessThan(before);
    // Both edges drive the same measure with a drag and persist it.
    const mainWidth = () => page.locator("main.wrap").evaluate((el) => Math.round(el.getBoundingClientRect().width));
    const dragEdge = async (selector: string, delta: number) => {
      const handle = page.locator(selector);
      const handleBox = (await handle.boundingBox())!;
      const hx = Math.round(handleBox.x + handleBox.width / 2);
      const hy = Math.round(handleBox.y) + 200;
      await page.mouse.move(hx, hy);
      await page.mouse.down();
      await page.mouse.move(hx + delta, hy, { steps: 4 });
      await page.mouse.up();
    };
    await dragEdge('.layout-edge[data-layout-edge="right"]', 30);
    await expect.poll(mainWidth).toBe(1280);
    expect((await prefs(page)).layouts.home).toMatchObject({ width: "custom", measure: 1280 });
    await dragEdge('.layout-edge[data-layout-edge="left"]', -30);
    await expect.poll(mainWidth).toBe(1340);
    expect((await prefs(page)).layouts.home).toMatchObject({ width: "custom", measure: 1340 });
    await right.dblclick();
    await expect(page.locator("html")).toHaveAttribute("data-width", "medium");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(right).toBeHidden();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  test("preferred width survives constriction and returns when space reopens", async ({ page }) => {
    await clearPrefs(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => localStorage.setItem("sidebar-collapsed", "true"));
    await page.goto(routes.reader);
    await page.click("#reading-toggle");
    await page.locator("#readerMeasure").evaluate((el: HTMLInputElement) => {
      el.value = "1000";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.keyboard.press("Escape");
    const article = () => page.locator(".reader article").evaluate((el) => Math.round(el.getBoundingClientRect().width));
    const stored = async () => (await prefs(page)).layouts.reader;
    // While space allows it, the effective width equals the preference.
    await expect.poll(article).toBe(1000);
    expect(await stored()).toMatchObject({ width: "custom", measure: 1000 });

    // Opening the dock consumes space: the effective width shrinks below the
    // preferred measure, which stays untouched in storage.
    await page.click("#sidebar-toggle");
    await expect(page.locator("html")).toHaveAttribute("data-width", "custom");
    await expect.poll(article).toBeLessThan(1000);
    expect(await stored()).toMatchObject({ width: "custom", measure: 1000 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    // Collapsing the dock again restores the preferred width without rewriting it.
    await page.click("#sidebar-toggle");
    await expect.poll(article).toBe(1000);

    // Narrowing the viewport clamps the effective width the same way, and
    // widening it brings the preferred width back.
    await page.setViewportSize({ width: 1000, height: 900 });
    await expect.poll(article).toBeLessThan(1000);
    expect(await stored()).toMatchObject({ width: "custom", measure: 1000 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(article).toBe(1000);
    expect(await stored()).toMatchObject({ width: "custom", measure: 1000 });
  });

  test("ClientRouter swaps scopes cleanly without flashing or leaving resize state", async ({ page }) => {
    await clearPrefs(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(routes.home);
    await chooseWidth(page, "wide");
    await page.goto(routes.reader);
    await chooseWidth(page, "full");
    await page.goto(routes.articles);
    // Capture the width applied in the swap frame itself, before paint.
    await page.evaluate(() => {
      document.addEventListener("astro:after-swap", () => {
        const root = document.documentElement;
        root.dataset.swapScope = root.dataset.layoutScope ?? "none";
        root.dataset.swapWidth = root.dataset.width ?? "none";
        root.dataset.swapResizing = `${root.dataset.resizingLayout ?? "none"}/${root.dataset.resizingReader ?? "none"}`;
      });
    });
    await page.locator('#knowledge-sidebar a[data-post="gradient-descent"]').first().click();
    await expect(page.locator("html")).toHaveAttribute("data-layout-scope", "reader");
    await expect(page.locator("html")).toHaveAttribute("data-swap-scope", "reader");
    await expect(page.locator("html")).toHaveAttribute("data-swap-width", "full");
    await expect(page.locator("html")).toHaveAttribute("data-swap-resizing", "none/none");
    await expect(page.locator("html")).not.toHaveAttribute("data-resizing-layout");
    await expect(page.locator("html")).not.toHaveAttribute("data-resizing-reader");
    // Real ClientRouter swaps, never a document navigation.
    expect(await page.evaluate(() => performance.getEntriesByType("navigation").length)).toBe(1);

    // The masthead link swaps to the articles scope with its own saved width.
    await page.locator('#nav a[href="/articles/"]').click();
    await expect(page.locator("html")).toHaveAttribute("data-layout-scope", "articles");
    await expect(page.locator("html")).toHaveAttribute("data-swap-scope", "articles");
    await expect(page.locator("html")).toHaveAttribute("data-swap-width", "medium");
    await expect(page.locator("html")).toHaveAttribute("data-swap-resizing", "none/none");
    expect(await page.evaluate(() => performance.getEntriesByType("navigation").length)).toBe(1);
    // Every scope kept its own preference through both swaps.
    const saved = await prefs(page);
    expect(Object.fromEntries(scopes.map((scope) => [scope, saved.layouts[scope].width]))).toMatchObject({
      home: "wide", articles: "medium", reader: "full",
    });
  });
});

  test("returning a drag to its origin restores the pre-drag preference in livePrefs", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(routes.reader);
    await page.evaluate(() => {
      localStorage.setItem("sidebar-collapsed", "true");
      localStorage.setItem("sz:user-prefs:v1", JSON.stringify({
        version: 1,
        fontScale: 1,
        leading: 1.8,
        layouts: { reader: { width: "custom", measure: 840 } },
      }));
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-width", "custom");
    await page.click("#reading-toggle");
    await expect(page.locator("#readerMeasure")).toHaveValue("840");

    await page.evaluate(async () => {
      const handle = document.querySelector<HTMLElement>('.reader-edge[data-reader-edge="right"]')!;
      handle.setPointerCapture = () => {};
      handle.releasePointerCapture = () => {};
      handle.hasPointerCapture = () => true;
      const send = (type: string, clientX: number) =>
        handle.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX, bubbles: true, cancelable: true, isPrimary: true, button: 0 }));
      send("pointerdown", 600);
      send("pointermove", 610);
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      // Return to origin and release in the same turn so the return rAF is cancelled.
      send("pointermove", 600);
      send("pointerup", 600);
    });

    expect((await prefs(page)).layouts.reader).toEqual({ width: "custom", measure: 840 });
    await expect(page.locator("#readerMeasure")).toHaveValue("840");
    await expect(page.locator(".measure-value")).toHaveText("840px");
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--reader-measure"))).toBe("840px");
  });

test("mid-drag blur and ClientRouter swap restore startPref with no phantom state", async ({ page }) => {
  await clearPrefs(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(routes.articles);
  const handle = page.locator('main[data-layout-scope="articles"] [data-layout-edge="right"]');
  await expect(handle).toBeVisible();
  await expect(handle).toHaveAttribute("aria-valuenow", "980");
  const box = (await handle.boundingBox())!;
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y) + 40;
  const rootMeasure = () => page.evaluate(() => document.documentElement.style.getPropertyValue("--page-measure"));

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, y, { steps: 4 });
  await expect.poll(rootMeasure).not.toBe("980px");
  await expect(page.locator("html")).toHaveAttribute("data-resizing-layout", "");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  expect(await rootMeasure()).toBe("980px");
  await expect(handle).toHaveAttribute("aria-valuenow", "980");
  await expect(page.locator("html")).not.toHaveAttribute("data-resizing-layout");
  await page.mouse.up();

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 50, y, { steps: 4 });
  await expect.poll(rootMeasure).not.toBe("980px");
  await expect(page.locator("html")).toHaveAttribute("data-resizing-layout", "");
  await page.evaluate(() => document.querySelector<HTMLAnchorElement>('#nav a[href="/topics/"]')!.click());
  await expect(page.locator("main")).toHaveAttribute("data-layout-scope", "topics");
  await page.mouse.up();

  await expect(page.locator("html")).not.toHaveAttribute("data-resizing-layout");
  await expect(page.locator("html")).not.toHaveAttribute("data-resizing-reader");
  const saved = await prefs(page);
  expect(saved === null || saved.layouts.articles.measure === 980).toBe(true);
  await page.locator('#nav a[href="/articles/"]').click();
  await expect(page.locator("main")).toHaveAttribute("data-layout-scope", "articles");
  expect(await rootMeasure()).toBe("980px");
  expect(await page.evaluate(() => performance.getEntriesByType("navigation").length)).toBe(1);
});

test("legacy string-only reading-prefs migrates to reader wide and retires after write", async ({ page }) => {
  await clearPrefs(page);
  await page.evaluate(() => localStorage.setItem("reading-prefs", JSON.stringify({ width: "wide" })));
  await page.goto(routes.reader);
  await expect(page.locator("html")).toHaveAttribute("data-width", "wide");
  expect((await prefs(page)).layouts.reader).toEqual({ width: "wide", measure: 900 });
  expect(await page.evaluate(() => localStorage.getItem("reading-prefs"))).toBeNull();
});
