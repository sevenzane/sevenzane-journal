import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  emptyResults,
  matchTaxonomy,
  suggestions,
  type DiscoveryItem,
} from "../src/lib/discovery";
import type { CatalogItem } from "../src/lib/catalog";
import { iconPaths } from "../src/lib/icons";

const gradient = "/articles/gradient-descent/";
const training = "/articles/training-dynamics/";
const mixedStatus = "1 article · 3 topics";
const palette = (page: Page) => page.locator("#site-search");
const input = (page: Page) => palette(page).getByRole("searchbox");
const status = (page: Page) => palette(page).getByRole("status");
const kind = (page: Page, name: string) =>
  page.locator(`#results a[role="option"][data-kind="${name}"]`);
const hrefs = (links: Locator) =>
  links.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));

async function open(page: Page) {
  await page.locator("#open").click();
  await expect(input(page)).toBeFocused();
}

async function expectGroups(page: Page, labels: Record<string, string>) {
  const groups = page.locator('#results > [role="group"]');
  await expect(groups).toHaveCount(Object.keys(labels).length);
  for (const [key, label] of Object.entries(labels)) {
    const group = page.locator(`#results > [data-group="${key}"]`);
    await expect(group).toHaveAttribute("aria-labelledby", "search-group-" + key);
    await expect(group).toHaveAccessibleName(label);
    await expect(group.locator(".result-group-label")).toHaveText(label);
    if (key !== "topics") await expect(group.locator(".result-kind")).toHaveCount(0);
  }
}

async function switchLanguage(page: Page) {
  const trigger = palette(page).locator(".language");
  const current = await page.locator("html").getAttribute("lang");
  await trigger.click();
  await palette(page)
    .locator(
      `#search-language-options [role="option"][data-value="${
        current === "zh-CN" ? "en" : "zh-CN"
      }"]`,
    )
    .click();
}

test("discovery ranks token prefixes and deduplicates suggestions and the six latest known IDs", () => {
  const catalog = Array.from(
    { length: 8 },
    (_, i) =>
      ({
        id: "p-" + i,
        url: "/p-" + i,
        title: "Article " + i,
      }) as CatalogItem,
  );
  const ids = catalog.map((item) => item.id);
  const rows = emptyResults([], catalog, ["missing", ids[2], ids[2], ...ids]);
  expect(
    rows.filter((row) => row.kind === "recent").map((row) => row.url),
  ).toEqual(["/p-2", "/p-0", "/p-1", "/p-3", "/p-4", "/p-5"]);
  const item = (title: string, count: number): DiscoveryItem => ({
    title,
    count,
    kind: "tag",
    label: "matchTag",
    url: "/tags/" + title,
  });
  const topics = [
    item("   ", 10),
    item("AI", 4),
    item("Neural Optimization", 1),
    item("Optimization", 2),
    item(" optimization ", 1),
    item("Data", 3),
  ];
  expect(suggestions(topics, "neural missing")).toEqual([
    "Neural Optimization",
    "AI",
    "Data",
    "Optimization",
  ]);
  expect(matchTaxonomy(topics, "OpTi Neu")).toEqual([topics[2]]);
  expect(matchTaxonomy(topics, "ization")).toEqual([]);
});

test("empty All lists clean live headings, recent articles and localized quick links", async ({
  page,
}) => {
  await page.goto(gradient);
  await page
    .locator("#experiment .heading-anchor")
    .waitFor({ state: "attached" });
  await page.evaluate(() => {
    localStorage.setItem(
      "sz:recent:v1",
      JSON.stringify([
        "gradient-descent",
        "gone",
        "training-dynamics",
        "gradient-descent",
        "speculative-decoding",
      ]),
    );
    const sub = document.createElement("h3");
    sub.id = "extra-section";
    sub.textContent = "Nested section";
    const button = document.createElement("button");
    button.className = "heading-anchor";
    button.textContent = "✓";
    sub.append(button);
    document.querySelector(".prose")!.append(sub);
  });
  await open(page);
  await expect(
    palette(page).getByRole("group", { name: "Search scope" }),
  ).toBeVisible();
  await expect(palette(page).locator('[data-scope="all"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(kind(page, "heading").locator("strong")).toHaveText([
    "The update rule",
    "Add momentum",
    "Experiment",
    "A stationary point can mislead",
    "Nested section",
  ]);
  await expect(kind(page, "heading").last()).toHaveAttribute("data-level", "3");
  await expectGroups(page, {
    heading: "On this page",
    recent: "Recently Viewed",
    quick: "Quick Links",
  });
  const prompt = status(page);
  await expect(prompt).toHaveText("Jump to a destination");
  await expect(prompt).toHaveAttribute("data-visual", "hidden");
  await expect(prompt).toHaveCSS("clip-path", "inset(50%)");
  await expect(prompt).toHaveCSS("width", "1px");
  await expect(prompt).toHaveCSS("height", "1px");
  expect(await palette(page).evaluate((dialog) =>
    dialog.querySelector("#results")!.getBoundingClientRect().top -
    dialog.querySelector(".search-scopes")!.getBoundingClientRect().bottom,
  )).toBe(0);
  const clock = page.locator("#search-group-recent .result-group-icon");
  await expect(page.locator("#results .result-group-icon")).toHaveCount(1);
  await expect(clock).toHaveAttribute("aria-hidden", "true");
  await expect(clock).toHaveCSS("width", "13px");
  await expect(clock).toHaveCSS("height", "13px");
  await expect(clock.locator("path")).toHaveAttribute("d", iconPaths.clock);
  expect(await kind(page, "recent").locator(".result-icon path").evaluateAll(
    (paths) => paths.map((path) => path.getAttribute("d")),
  )).toEqual([iconPaths.doc, iconPaths.doc]);
  await expect(kind(page, "quick").first().locator(".result-icon path"))
    .toHaveAttribute("d", iconPaths.files);
  await input(page).press("ArrowDown");
  await expect(kind(page, "heading").nth(1)).toHaveAttribute("aria-selected", "true");
  expect(await hrefs(kind(page, "recent"))).toEqual([gradient, training]);
  expect(await hrefs(kind(page, "quick"))).toEqual([
    "/articles/",
    "/topics/",
    "/series/",
    "/archive/",
  ]);
  await expect(kind(page, "quick").locator("strong")).toHaveText([
    "Articles",
    "Topics",
    "Series",
    "Archive",
  ]);
  await switchLanguage(page);
  await expect(prompt).toHaveText("快速跳转");
  await expect(prompt).toHaveAttribute("data-visual", "hidden");
  await expect(clock.locator("path")).toHaveAttribute("d", iconPaths.clock);
  await expectGroups(page, {
    heading: "本页标题",
    recent: "最近浏览",
    quick: "快捷链接",
  });
  await expect(kind(page, "quick").locator("strong")).toHaveText([
    "文章",
    "主题",
    "系列",
    "归档",
  ]);
  await input(page).fill("optimization");
  await expect(prompt).toHaveText("1 篇文章 · 3 个主题");
  await expect(prompt).not.toHaveAttribute("data-visual");
  await expect(prompt).toHaveCSS("clip-path", "none");
  await expect(prompt).toBeVisible();
});

test("All separates full-text counts from topic counts and links to each destination", async ({
  page,
}) => {
  await page.goto("/");
  for (const [query, name, path] of [
    [
      "optimization",
      "subcategory",
      "/topics/categories/machine-learning/optimization/",
    ],
    ["optimization", "tag", "/topics/tags/optimization/"],
    ["optimization", "series", "/series/neural-optimization/"],
    ["machine learning", "category", "/topics/categories/machine-learning/"],
  ]) {
    await open(page);
    await input(page).fill(query);
    if (query === "optimization") {
      await expect(status(page)).toHaveText(mixedStatus);
      await expect(kind(page, "article")).toHaveAttribute("href", training);
      await expect(page.locator("#results a")).toHaveCount(4);
    }
    await expect(kind(page, name)).toHaveAttribute("href", path);
    await kind(page, name).click();
    await expect(page).toHaveURL(path);
    await expect(palette(page)).toBeHidden();
    await expect(page.locator("#main-content")).toBeFocused();
  }
});

test("draft-only destinations stay on the development server", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4438/");
  const payload = page.locator("#discovery-catalog");
  const devText = await payload.textContent();
  expect(devText).toContain("Inference Experiments");
  expect(devText).toContain("Proposalverification");
  await open(page);
  await input(page).fill("Proposalverification");
  await expect(kind(page, "tag")).toHaveAttribute(
    "href",
    "/topics/tags/proposalverification/",
  );
  await expect(kind(page, "article")).toHaveAttribute(
    "href",
    "/articles/speculative-decoding/",
  );
  await page.goto("/");
  await expect(payload).toHaveCount(1);
  expect(await payload.textContent()).not.toMatch(
    /draft|proposalverification|speculative|inference[- ]experiments/i,
  );
  await open(page);
  await input(page).fill('"Proposalverification"');
  await expect(status(page)).toHaveText("No results");
  await expect(page.locator("#results > *")).toHaveCount(0);
});

test("a persisted palette follows chapter swaps and jumps to the heading with the query string intact", async ({
  page,
}) => {
  await page.goto(gradient);
  await open(page);
  await expect(kind(page, "heading").first()).toHaveAttribute(
    "href",
    "#the-update-rule",
  );
  await page.keyboard.press("Escape");
  const persisted = await page.locator("#discovery-catalog").elementHandle();
  await page.locator(".chapters [rel=next]").click();
  await expect(page).toHaveURL(training);
  expect(
    await persisted!.evaluate(
      (node) => node === document.querySelector("#discovery-catalog"),
    ),
  ).toBe(true);
  await page.evaluate(() =>
    history.replaceState(history.state, "", "?from=series"),
  );
  await open(page);
  await expect(kind(page, "heading").locator("strong")).toHaveText([
    "One optimizer step",
    "Cosine decay",
    "Diagnose a plateau",
  ]);
  await input(page).fill("cosine");
  await expect(kind(page, "heading")).toHaveAttribute("href", "#cosine-decay");
  await expect(status(page)).toContainText("1 heading");
  await input(page).press("End");
  await input(page).press("Enter");
  await expect(page).toHaveURL(training + "?from=series#cosine-decay");
  await expect(palette(page)).toBeHidden();
  await expect(page.locator("#cosine-decay")).toBeFocused();
  await expect(page.locator("#main-content")).not.toBeFocused();
  await expect(page.locator("#cosine-decay")).toBeInViewport();
});

test("an open bookmark search tracks another tab and retains a valid selection", async ({
  page, context,
}) => {
  await page.goto("/");
  const other = await context.newPage();
  await other.goto("/");
  const update = (ids: string[]) => other.evaluate((ids) => {
    localStorage.setItem("sz:bookmarks:v1", JSON.stringify(ids));
  }, ids);
  await open(page);
  await palette(page).locator('[data-scope="bookmarks"]').click();
  await input(page).fill("optimization");
  await update(["gradient-descent", "training-dynamics"]);
  const options = kind(page, "article");
  await expect(options).toHaveCount(2);
  await input(page).press("ArrowDown");
  const selected = page.locator('#results [aria-selected="true"]');
  await expect(selected).toHaveAttribute("href", training);
  await update(["training-dynamics", "gradient-descent"]);
  await expect(options.first()).toHaveAttribute("href", training);
  await expect(selected).toHaveAttribute("href", training);
  await expect(input(page)).toHaveAttribute("aria-activedescendant", "search-hit-0");
  await update(["gradient-descent"]);
  await expect(selected).toHaveAttribute("href", gradient);
  await expect(input(page)).toHaveAttribute("aria-activedescendant", "search-hit-0");
  await other.evaluate(() => localStorage.clear());
  await expect(options).toHaveCount(0);
  await expect(input(page)).not.toHaveAttribute("aria-activedescendant");
  await expect(input(page)).toHaveValue("optimization");
  await other.close();
});

test("tree folder changes merge across tabs and clear live", async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const tree = page.locator("#knowledge-sidebar");
  await expect(tree.locator(".tree-tags-more")).toHaveAttribute("aria-controls", "tree-tags");
  await expect(tree.locator("#tree-tags")).toHaveCount(1);
  await page.evaluate(() => document.fonts.ready);
  expect(await tree.locator("#tree-title").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const folders = tree.locator('[data-group="categories"] > [data-folder-path]');
  const first = folders.nth(0).locator(".twisty").first();
  const second = folders.nth(1).locator(".twisty").first();
  const paths = await folders.evaluateAll((nodes) =>
    nodes.slice(0, 2).map((node) => node.getAttribute("data-folder-path")!));
  const other = await context.newPage();
  await other.goto("/");
  const key = "sz:tree-folders:v1";
  await other.evaluate(({ key, path }) => {
    localStorage.setItem(key, JSON.stringify([path]));
  }, { key, path: paths[0] });
  await expect(first).toHaveAttribute("aria-expanded", "false");
  await second.click();
  expect(await other.evaluate((key) => JSON.parse(localStorage.getItem(key)!), key))
    .toEqual(paths.sort());
  await other.evaluate(() => localStorage.clear());
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await expect(second).toHaveAttribute("aria-expanded", "true");
  await other.close();
});

test("Bookmarks searches saved metadata independently when Pagefind cannot load", async ({
  page,
}) => {
  await page.route("**/pagefind/pagefind.js", (route) => route.abort());
  await page.goto("/");
  await open(page);
  const saved = palette(page).locator('[data-scope="bookmarks"]');
  const all = palette(page).locator('[data-scope="all"]');
  await saved.click();
  await expect(status(page)).toHaveText("No saved articles yet.");
  await expect(status(page)).not.toHaveAttribute("data-visual");
  await expect(input(page)).toHaveAccessibleName("Search saved article metadata");
  await expect(page.locator("#results > *")).toHaveCount(0);
  await page.evaluate(() =>
    localStorage.setItem(
      "sz:bookmarks:v1",
      JSON.stringify([
        "gradient-descent",
        "speculative-decoding",
        "gone",
        "reliable-agents",
        "gradient-descent",
      ]),
    ),
  );
  await page.keyboard.press("Escape");
  await open(page);
  await expect(saved).toHaveAttribute("aria-pressed", "true");
  expect(await hrefs(kind(page, "article"))).toEqual([
    gradient,
    "/articles/reliable-agents/",
  ]);
  await input(page).fill("optimization");
  await expect(kind(page, "article")).toHaveAttribute("href", gradient);
  await all.click();
  await expect(input(page)).toHaveValue("optimization");
  await expect(status(page)).toHaveText(
    "Search is unavailable. Please try again later.",
  );
  await expect(status(page)).not.toHaveAttribute("data-visual");
  await expect(page.locator("#results > *")).toHaveCount(0);
  await expect(page.locator("#search-suggestions button")).toHaveCount(0);
  await saved.click();
  await expect(kind(page, "article")).toHaveAttribute("href", gradient);
  await switchLanguage(page);
  await expect(saved).toHaveAttribute("aria-pressed", "true");
  await expect(input(page)).toHaveAccessibleName("搜索收藏文章的元数据");
  await expect(input(page)).toHaveValue("optimization");
  await expect(kind(page, "article")).toHaveAttribute("aria-selected", "true");
  await input(page).fill("deduplication");
  await expect(status(page)).toHaveText("未找到结果");
  await expect(page.locator("#results > *")).toHaveCount(0);
  await page.locator("#search-suggestions button").first().click();
  await expect(kind(page, "article").first()).toBeVisible();
});

test("suggestions outside the listbox run the same ranked searches in the article explorer", async ({
  page,
}) => {
  await page.goto("/articles/");
  await open(page);
  const miss = "zzzzzznomatch";
  await input(page).fill(miss);
  await expect(status(page)).toHaveText("No results");
  await expect(page.locator("#results > *")).toHaveCount(0);
  await expect(input(page)).not.toHaveAttribute("aria-activedescendant");
  const buttons = page.locator("#site-search > #search-suggestions > button");
  await expect(buttons.first()).toBeVisible();
  const labels = await buttons.allTextContents();
  expect(new Set(labels).size).toBe(labels.length);
  expect(labels.every((label) => label.trim().length > 0)).toBe(true);
  await page
    .locator("#search-suggestions")
    .getByRole("button", { name: "Optimization", exact: true })
    .click();
  await expect(input(page)).toHaveValue("Optimization");
  await expect(status(page)).toHaveText(mixedStatus);
  await expect(buttons).toHaveCount(0);
  await page.keyboard.press("Escape");
  const explorer = page.locator(".article-filters");
  const query = explorer.getByRole("searchbox");
  await query.fill(miss);
  const choices = explorer.locator(".no-matches .query-suggestions button");
  await expect(choices).toHaveText(labels);
  await choices.first().click();
  await expect(query).toHaveValue(labels[0]);
  await expect(query).toBeFocused();
  await expect(explorer.locator(".no-matches")).toBeHidden();
  await expect(
    page.locator(".article-list [data-article-id]:visible").first(),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.get("q")).toBe(labels[0]);
});

test("the Enter keycap stays on one line without moving title or badge columns", async ({
  page,
}) => {
  await page.setViewportSize({ width: 701, height: 900 });
  await page.goto("/");
  await open(page);
  await input(page).fill("optimization");
  await expect(status(page)).toHaveText(mixedStatus);
  await page.evaluate(() => document.fonts.ready);
  const columns = () =>
    page.locator("#results a").evaluateAll((rows) =>
      rows.map((row) => getComputedStyle(row).gridTemplateColumns),
    );
  const before = await columns();
  for (const key of ["Home", "ArrowDown", "ArrowDown", "End"]) {
    await input(page).press(key);
    const cue = page.locator("#results a.active kbd.result-enter");
    await expect(cue).toBeVisible();
    await expect(cue).toHaveText("↵ Enter");
    await expect(cue).toHaveAttribute("aria-hidden", "true");
    expect(await cue.evaluate((node) => {
      const text = document.createRange();
      text.selectNodeContents(node);
      const box = node.getBoundingClientRect();
      const rect = text.getBoundingClientRect();
      return rect.height < 2 * parseFloat(getComputedStyle(node).lineHeight) &&
        rect.left >= box.left && rect.right <= box.right;
    })).toBe(true);
    expect(await columns()).toEqual(before);
  }
});

test("rapid palette navigation moves one highlight without reflow or fading", async ({
  page,
}) => {
  await page.goto("/");
  await open(page);
  const first = kind(page, "quick").first();
  await expect(first).toHaveCSS("box-shadow", "none");
  await expect(first).toHaveCSS("transition-property", "none");
  await expect(first.locator("strong")).toHaveCSS("font-weight", "550");

  // Sample synchronously after each event so a trailing fade cannot settle first.
  const sample = () => input(page).evaluate((field) => {
    const rows = Array.from(document.querySelectorAll("#results a"));
    const iconColor = (row: Element) => getComputedStyle(row.querySelector(".result-icon")!).color;
    const accent = iconColor(rows[0]);
    const highlights = () => ({
      fills: rows.flatMap((row, i) =>
        getComputedStyle(row).backgroundColor === "rgba(0, 0, 0, 0)" ? [] : [i],
      ),
      icons: rows.flatMap((row, i) => iconColor(row) === accent ? [i] : []),
    });
    const samples = [highlights()];
    for (const target of [2, 0]) {
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      samples.push(highlights());
      rows[target].dispatchEvent(new PointerEvent("pointermove", {
        bubbles: true, pointerType: "mouse", clientX: 20 + target * 10,
      }));
      samples.push(highlights());
    }
    return samples;
  });
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    await page.emulateMedia({ reducedMotion });
    expect(await sample()).toEqual([0, 1, 2, 3, 0].map((i) => ({ fills: [i], icons: [i] })));
  }
  await expect(kind(page, "quick").nth(1).locator("strong")).toHaveCSS("font-weight", "550");
});

test("palette focus follows the active descendant without adding Tab stops", async ({ page }) => {
  await page.goto("/");
  await open(page);
  const options = page.locator('#results a[role="option"]');
  const first = options.first();
  const second = options.nth(1);
  await input(page).press("ArrowDown");
  await expect(input(page)).toBeFocused();
  expect(await input(page).evaluate((field) => field.matches(":focus-visible"))).toBe(true);
  expect(await options.evaluateAll((rows) => rows.every((row) => row.tabIndex === -1))).toBe(true);
  await expect(second).toHaveAttribute("aria-selected", "true");
  await expect(input(page)).toHaveAttribute("aria-activedescendant", (await second.getAttribute("id"))!);
  const expectRing = async (row: Locator) => {
    await expect(row).toHaveCSS("outline-style", "solid");
    await expect(row).toHaveCSS("outline-width", "2px");
    await expect(row).toHaveCSS("outline-offset", "-2px");
  };
  await expectRing(second);
  await expect(first).toHaveCSS("outline-style", "none");
  await first.focus();
  await expectRing(first);
  await expect(second).toHaveCSS("outline-style", "none");
});

test("pointer and keyboard share one selection through article navigation and scrolling", async ({
  page,
}) => {
  await page.goto("/");
  await open(page);
  await input(page).fill("gradient");
  const list = page.locator("#results");
  const options = list.getByRole("option");
  await expect(options).toHaveCount(2);
  const second = options.nth(1);
  const path = (await second.getAttribute("href"))!;
  async function selected(option: Locator) {
    const id = (await option.getAttribute("id"))!;
    await expect(list.locator(".active")).toHaveId(id);
    await expect(list.locator('[aria-selected="true"]')).toHaveId(id);
    await expect(input(page)).toHaveAttribute("aria-activedescendant", id);
    await expect
      .poll(() =>
        options.evaluateAll((nodes) =>
          nodes
            .filter(
              (row) =>
                getComputedStyle(row).backgroundColor !== "rgba(0, 0, 0, 0)",
            )
            .map((row) => row.id),
        ),
      )
      .toEqual([id]);
  }
  await second.hover();
  await selected(second);
  await page.keyboard.press("ArrowUp");
  await selected(options.first());
  await second.hover({ position: { x: 12, y: 12 } });
  await selected(second);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(path);
  await expect(page.locator("#main-content")).toBeFocused();

  await page.setViewportSize({ width: page.viewportSize()!.width, height: 600 });
  await open(page);
  await palette(page).locator(".search-clear").click();
  await expect(kind(page, "recent").first()).toHaveAttribute("href", path);
  await expect(kind(page, "heading").first()).toBeVisible();
  await second.hover();
  await selected(second);
  const box = (await second.boundingBox())!;
  const clientX = Math.floor(box.x + box.width / 2);
  const clientY = Math.floor(box.y + box.height / 2);
  await page.mouse.move(clientX, clientY);
  await page.keyboard.press("End");
  expect(await list.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await page.mouse.move(clientX + 1, clientY);
  await second.dispatchEvent("pointermove", { pointerType: "touch", clientX: 25 });
  await second.dispatchEvent("pointermove", { pointerType: "mouse", buttons: 1, clientX: 25 });
  await selected(options.last());
  await page.keyboard.press("Home");
  await selected(options.first());
  await expect(list.locator(".result-group-label").first()).toBeInViewport({ ratio: 1 });
});

test("mixed keyboard navigation and the language footer preserve a single active destination", async ({
  page,
}) => {
  await page.goto("/");
  await open(page);
  await input(page).fill("optimization");
  await expect(status(page)).toHaveText(mixedStatus);
  const list = palette(page).getByRole("listbox");
  const options = list.getByRole("option");
  await expectGroups(page, { article: "Articles", topics: "Topics" });
  await expect(options.locator(".result-kind")).toHaveText([
    "Subcategory",
    "Tag",
    "Series",
  ]);
  await expect(list.locator("[data-minutes]")).toHaveText(/^\d+ min read$/);
  await expect(options).toHaveCount(4);
  await expect(list.locator("button")).toHaveCount(0);
  const paths = await hrefs(options);
  async function selected(index: number) {
    const id = "search-hit-" + index;
    await expect(page.locator("#" + id)).toHaveCount(1);
    await expect(input(page)).toHaveAttribute("aria-activedescendant", id);
    const active = list.locator('[aria-selected="true"]');
    await expect(active).toHaveCount(1);
    await expect(active).toHaveId(id);
    await expect(active).toHaveAttribute("href", paths[index]!);
    if (page.viewportSize()!.width >= 701) {
      await expect(active.locator(".result-enter")).toBeVisible();
      await expect(active.locator(".result-enter")).toHaveText("↵ Enter");
      await expect(list.locator(".result-enter:visible")).toHaveCount(1);
    }
  }
  await selected(0);
  for (const [key, index] of [
    ["ArrowDown", 1],
    ["ArrowUp", 0],
    ["End", 3],
    ["Home", 0],
    ["ArrowDown", 1],
  ] as const) {
    await input(page).press(key);
    await selected(index);
  }
  const footer = palette(page).locator(".search-footer");
  await expect(footer).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(footer.locator(".search-hints kbd")).toHaveText([
    "↑↓",
    "↵",
    "Esc",
  ]);
  await expect(
    footer.locator(".search-language > span"),
  ).toHaveText("Interface language");
  await input(page).dispatchEvent("compositionstart");
  await switchLanguage(page);
  await expect(footer.locator(".search-language > span")).toHaveText(
    "界面语言",
  );
  await expect(footer.locator(".language")).toHaveAccessibleName(
    "界面语言：中文",
  );
  await expect(input(page)).toHaveValue("optimization");
  await expect(palette(page).locator('[data-scope="all"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(status(page)).toHaveText("1 篇文章 · 3 个主题");
  await expectGroups(page, { article: "文章", topics: "主题" });
  await expect(list.locator("[data-minutes]")).toHaveText(/^\d+ 分钟阅读$/);
  await expect(options.locator(".result-kind")).toHaveText([
    "子分类",
    "标签",
    "系列",
  ]);
  expect(await hrefs(options)).toEqual(paths);
  await selected(1);
  await input(page).dispatchEvent("keydown", {
    key: "Enter",
    isComposing: true,
  });
  await expect(palette(page)).toBeVisible();
  await input(page).dispatchEvent("compositionend");
  await page.keyboard.press("Escape");
  await expect(page.locator("#open")).toBeFocused();
  await open(page);
  await expect(input(page)).toHaveValue("optimization");
  await expect(options).toHaveCount(4);
  await input(page).press("End");
  await selected(3);
  await input(page).press("Enter");
  await expect(page).toHaveURL(paths[3]!);
  await expect(page.locator("#main-content")).toBeFocused();
});

for (const method of ["Escape", "backdrop", "close"]) {
  test(
    method +
      " invalidates pending requests, clears highlights and refreshes on reopen",
    async ({ page }) => {
      await page.route("**/pagefind/pagefind.js", (route) =>
        route.fulfill({
          contentType: "text/javascript",
          body: `
        let calls = 0;
        export async function search(query) {
          const call = ++calls;
          if (call === 2) await new Promise(resolve => { window.releasePending = resolve; });
          return { results: [{ data: async () => {
            if (call === 2) window.staleRead = true;
            return {
              url: "/articles/gradient-descent/",
              excerpt: "Keep <mark>" + query + "</mark> visible.",
              meta: { title: "Result " + call },
            };
          } }] };
        }
      `,
        }),
      );
      await page.goto("/");
      await open(page);
      const hasMarks = () =>
        page.evaluate(() => CSS.highlights.has("search-match"));
      const dismiss = async () => {
        if (method === "Escape") await page.keyboard.press("Escape");
        else if (method === "backdrop") await page.mouse.click(3, 3);
        else await palette(page).locator(".close").click();
        await expect(palette(page)).toBeHidden();
        await expect(page.locator("#open")).toBeFocused();
        expect(await hasMarks()).toBe(false);
      };
      await input(page).fill("momentum");
      await expect(kind(page, "article").locator("strong")).toHaveText(
        "Result 1",
      );
      expect(await hasMarks()).toBe(true);
      await dismiss();
      await open(page);
      await page.waitForFunction(() => "releasePending" in window);
      await dismiss();
      await page.evaluate(() =>
        (window as Window & { releasePending?: () => void }).releasePending!(),
      );
      await open(page);
      await expect(input(page)).toHaveValue("momentum");
      await expect(kind(page, "article").locator("strong")).toHaveText(
        "Result 3",
      );
      expect(await page.evaluate(() => "staleRead" in window)).toBe(false);
      expect(await hasMarks()).toBe(true);
      await dismiss();
    },
  );
}

for (const theme of ["light", "dark"]) {
  test(
    theme + " palette has one glass surface and no horizontal overflow",
    async ({ page }) => {
      await page.addInitScript(
        (mode) => localStorage.setItem("theme", mode),
        theme,
      );
      await page.goto(gradient);
      await open(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const dialog = palette(page);
      const [surface, line, accent, selected, ink] = await dialog.evaluate((element) =>
        ["--surface-floating-glass", "--line", "--accent", "--nav-selected", "--ink"].map((name) => {
          const probe = document.createElement("span");
          probe.style.color = "var(" + name + ")";
          element.append(probe);
          const color = getComputedStyle(probe).color;
          probe.remove();
          return color;
        }),
      );
      await expect(dialog).toHaveCSS("background-color", surface);
      await expect(dialog).toHaveCSS("backdrop-filter", "blur(12px) saturate(1.12)");
      await expect(dialog.locator(".search-footer")).toHaveCSS(
        "border-top-color",
        line,
      );
      const active = dialog.locator("#results a.active");
      await expect(active).toHaveCSS("background-color", selected);
      await expect(active).toHaveCSS("border-radius", "8px");
      await expect(active).toHaveCSS("box-shadow", "none");
      await expect(active).toHaveCSS("transition-property", "none");
      await expect(active).toHaveCSS("color", ink);
      await expect(active.locator("strong")).toHaveCSS("color", ink);
      await expect(active.locator(".result-icon")).toHaveCSS("color", accent);
      expect(await active.evaluate((row) => getComputedStyle(row, "::before").content))
        .toBe("none");
      for (const width of [320, 390, 1280, 1440]) {
        await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
        await expect(dialog.locator(".search-scopes button").first()).toHaveCSS(
          "min-height", width < 701 ? "44px" : "36px",
        );
        await expect(dialog.locator("#search-language")).toHaveCSS(
          "height", width < 701 ? "44px" : "28px",
        );
        await expect(dialog.locator(".search-language > span")).toHaveCSS(
          "clip-path", width <= 520 ? "inset(50%)" : "none",
        );
        for (const query of ["", "optimization", "zzzzzznomatch"]) {
          await input(page).fill(query);
          if (!query) {
            await expect(kind(page, "quick")).toHaveCount(4);
            await expect(kind(page, "recent").first()).toBeAttached();
            await expect(kind(page, "heading").first()).toBeAttached();
          } else {
            await expect(status(page)).toHaveText(
              query === "optimization" ? mixedStatus : "No results",
            );
            await expect(status(page)).not.toHaveAttribute("data-visual");
          }
          const rows = dialog.locator("#results a");
          await expect(rows.locator('svg.result-icon[aria-hidden="true"][width="16"][height="16"]'))
            .toHaveCount(await rows.count());
          const dimensions = await rows.evaluateAll(async (nodes) => {
            await document.fonts.ready;
            return nodes.map((row) => {
              const title = row.querySelector("strong")!;
              const svg = row.querySelector(".result-icon")!;
              const icon = svg.getBoundingClientRect();
              const size = getComputedStyle(svg);
              const line = parseFloat(getComputedStyle(title).lineHeight);
              return {
                article: row.getAttribute("data-kind") === "article",
                height: row.getBoundingClientRect().height,
                iconSize: [size.width, size.height],
                offset: icon.top + icon.height / 2 - title.getBoundingClientRect().top - line / 2,
              };
            });
          });
          for (const { article, height, iconSize, offset } of dimensions) {
            expect(iconSize).toEqual(["16px", "16px"]);
            expect(Math.abs(offset)).toBeLessThan(0.1);
            if (width < 701) expect(height).toBeGreaterThanOrEqual(44);
            else if (!article) {
              expect(height).toBeGreaterThanOrEqual(36);
              expect(height).toBeLessThanOrEqual(40);
            }
          }
          const overflow = await page.evaluate(() => {
            return [
              ...document.querySelectorAll(
                'html, #site-search, #site-search > :not([data-visual="hidden"]), #results > .result-group, #results a, #results strong',
              ),
            ]
              .filter((node) => node.scrollWidth > node.clientWidth)
              .map((node) => node.id || node.className);
          });
          expect(overflow, String(width) + " " + query).toEqual([]);
        }
      }
    },
  );
}

test("palette press scales inner glyphs only, keeps rows steady and stops under reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await open(page);
  await input(page).fill("optimization");
  await expect(page.locator("#results")).toHaveCSS("scrollbar-width", "thin");
  const rows = page.locator("#results a");
  await expect(rows.first()).toBeVisible();

  const snapshot = (selector: string, glyph?: string) =>
    page.evaluate(
      ({ selector, glyph }) => {
        const el = document.querySelector<HTMLElement>(selector)!;
        const box = el.getBoundingClientRect();
        const target = glyph
          ? el.querySelector<HTMLElement>(glyph)
          : null;
        return {
          width: box.width,
          height: box.height,
          transform: getComputedStyle(el).transform,
          glyph: target ? getComputedStyle(target).transform : null,
        };
      },
      { selector, glyph },
    );
  const press = async (selector: string) => {
    await page.locator(selector).hover();
    await page.mouse.down();
    return async () => {
      // Release inside the dialog's search row so the click never dismisses it.
      const box = (await page.locator("#site-search input").boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.up();
    };
  };

  for (const [selector, glyph] of [
    ["#site-search button.search-clear", "svg"],
    ["#site-search button.close", "kbd"],
  ] as const) {
    const release = await press(selector);
    await expect(page.locator(selector).locator(glyph)).toHaveCSS("transition-duration", "0.11s");
    await expect
      .poll(async () => (await snapshot(selector, glyph)).glyph)
      .toBe("matrix(0.95, 0, 0, 0.95, 0, 0)");
    const pressed = await snapshot(selector, glyph);
    expect(pressed.transform, `${selector} outer box never scales`).toBe(
      "none",
    );
    expect(pressed.width).toBeGreaterThanOrEqual(44);
    expect(pressed.height).toBeGreaterThanOrEqual(44);
    await release();
  }

  const row = rows.first();
  await row.hover();
  await page.mouse.down();
  await page.waitForTimeout(50);
  const rowPressed = await snapshot("#results a");
  expect(rowPressed.transform, "search result rows never scale").toBe("none");
  const rowBox = (await input(page).boundingBox())!;
  await page.mouse.move(
    rowBox.x + rowBox.width / 2,
    rowBox.y + rowBox.height / 2,
  );
  await page.mouse.up();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect
    .poll(() =>
      page.evaluate(
        () => matchMedia("(prefers-reduced-motion: reduce)").matches,
      ),
    )
    .toBe(true);
  for (const [selector, glyph] of [
    ["#site-search button.search-clear", "svg"],
    ["#site-search button.close", "kbd"],
  ] as const) {
    const release = await press(selector);
    await page.waitForTimeout(60);
    const pressed = await snapshot(selector, glyph);
    expect(pressed.transform, `${selector} reduced-motion outer`).toBe("none");
    expect(pressed.glyph, `${selector} reduced-motion glyph`).toBe("none");
    await release();
  }
});
