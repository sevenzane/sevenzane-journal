import {
  test as base,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { relatedPosts, relatedPostsWithReasons, type Post } from "../src/lib/content";
import {
  DEFAULT_FILTER,
  filterCatalog,
  type CatalogItem,
} from "../src/lib/catalog";

const test = base.extend<{ audit: void }>({
  audit: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        // Chromium also logs a failed resource for the intentionally missing document.
        if (
          m.type() === "error" &&
          !(
            m.location().url.endsWith("/missing-page/") &&
            m.text().includes("404")
          )
        )
          errors.push(m.text() + " " + m.location().url);
      });
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});
const gradient = "/articles/gradient-descent/";
const training = "/articles/training-dynamics/";
const machineLearning = "/topics/categories/machine-learning/";
const optimizationPath = machineLearning + "optimization/";
const seriesPath = "/series/neural-optimization/";
const mobile = (page: Page) => page.viewportSize()!.width < 930;
async function selectPanel(trigger: Locator) {
  const id = await trigger.getAttribute("aria-controls");
  expect(id).toBeTruthy();
  return trigger.page().locator(`.select-panel[role="listbox"][id="${id}"]`);
}

async function choose(trigger: Locator, value: string) {
  await trigger.click();
  const panel = await selectPanel(trigger);
  await panel.locator(`[role="option"][data-value="${value}"]`).click();
  await expect(panel).toBeHidden();
  await expect(trigger).toHaveAttribute("value", value);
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
async function navigate(page: Page, label: string) {
  if (mobile(page)) await page.getByRole("button", { name: "Menu" }).click();
  const link = page.locator("#nav").getByRole("link", { name: label, exact: true });
  const target = new URL((await link.getAttribute("href"))!, page.url()).href;
  await link.click();
  await expect(page).toHaveURL(target);
}
// Compact layouts collapse the secondary facets until one is active.
async function openFacets(page: Page) {
  const disclosure = page.locator(".article-filters .facet-disclosure").first();
  if (
    (await disclosure.count()) &&
    !(await disclosure.evaluate((el: HTMLDetailsElement) => el.open))
  )
    await disclosure.locator("> summary").click();
}
for (const path of [gradient, training]) {
  test(`KaTeX fonts, scripts and equation layout on ${path}`, async ({
    page,
  }) => {
    await page.goto(path);
    await fits(page);
    const fonts = await page.evaluate(() =>
      Array.from(document.fonts)
        .filter((face) => face.status === "loaded")
        .map((face) => face.family),
    );
    expect(fonts).toEqual(expect.arrayContaining(["KaTeX_Main", "KaTeX_Math"]));

    const formulas = page.locator(".prose .katex");
    await expect(formulas.first()).toHaveCSS("overflow-wrap", "normal");
    const clipped = await formulas.evaluateAll((items) =>
      items.every((item) => {
        const mathml = item.querySelector(".katex-mathml");
        if (!mathml) return false;
        const { width, height } = mathml.getBoundingClientRect();
        return (
          width <= 2 &&
          height <= 2 &&
          getComputedStyle(mathml).clipPath === "inset(50%)"
        );
      }),
    );
    expect(clipped).toBe(true);

    const examples =
      path === gradient
        ? [
            ["inline", "x", "0", "sub"],
            ["inline", "x", "2", "sup"],
            ["display", "x", "t+1", "sub"],
          ]
        : [
            ["inline", "g", "t", "sub"],
            ["display", "η", "t", "sub"],
          ];
    for (const [kind, letter, value, position] of examples) {
      const glyphs = await page.locator(".prose .msupsub").evaluateAll(
        (scripts, [kind, letter, value]) => {
          for (const script of scripts) {
            if (!!script.closest(".katex-display") !== (kind === "display"))
              continue;
            const base = script.previousElementSibling;
            const glyph = script.querySelector(".mord");
            if (base?.textContent !== letter || glyph?.textContent !== value)
              continue;
            const size = (el: Element) =>
              parseFloat(getComputedStyle(el).fontSize);
            const center = (el: Element) => {
              const rect = el.getBoundingClientRect();
              return rect.top + rect.height / 2;
            };
            return {
              ratio: size(glyph) / size(base),
              offset: center(glyph) - center(base),
            };
          }
        },
        [kind, letter, value],
      );
      expect(glyphs, `${kind} ${letter} script ${value}`).toBeDefined();
      expect(glyphs!.ratio).toBeGreaterThan(0.62);
      expect(glyphs!.ratio).toBeLessThan(0.78);
      if (position === "sup") expect(glyphs!.offset).toBeLessThan(0);
      else expect(glyphs!.offset).toBeGreaterThan(0);
    }

    const displays = page.locator(".prose .katex-display");
    for (const display of await displays.all()) {
      await expect(display).toHaveCSS("overflow-x", "auto");
      expect(
        await display.evaluate((el) => el.scrollHeight <= el.clientHeight),
      ).toBe(true);
    }
    if (mobile(page) && path === gradient) {
      const edges = await displays.last().evaluate((el) => {
        const equation = el.querySelector(".katex")!;
        const box = el.getBoundingClientRect();
        const start = equation.getBoundingClientRect().left - box.left;
        const end = box.right - equation.getBoundingClientRect().right;
        return { start, end, distance: el.scrollWidth - el.clientWidth };
      });
      // The stacked momentum update fits the compact column without panning.
      expect(edges.distance).toBe(0);
      expect(edges.start).toBeGreaterThanOrEqual(-1);
      expect(edges.end).toBeGreaterThanOrEqual(-1);
    }
    for (const theme of ["dark", "light"]) {
      await page.emulateMedia({ media: "screen" });
      await choose(page.locator("#theme"), theme);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      for (const media of ["screen", "print"] as const) {
        await page.emulateMedia({ media });
        const ink = await page
          .locator(".prose")
          .evaluate((el) => getComputedStyle(el).color);
        await expect(formulas.first()).toHaveCSS("color", ink);
        await expect(displays.last()).toHaveCSS("color", ink);
        if (media === "print")
          await expect(displays.last()).toHaveCSS("overflow-x", "visible");
      }
    }
  });
}

test("static routes, metadata, feed, sitemap and draft isolation", async ({
  page,
  request,
}) => {
  const files = readdirSync("dist", {
    recursive: true,
    encoding: "utf8",
  }).filter((f) => /\.(html|xml)$/.test(f));
  expect(files).toContain("sitemap-0.xml");
  const published = newestIds.map((id) => `/articles/${id}/`).sort();
  expect(
    files
      .filter((file) => /^articles\/.+\/index\.html$/.test(file))
      .map((file) => "/" + file.replace(/index\.html$/, ""))
      .sort(),
  ).toEqual(published);
  const sitemap = readFileSync("dist/sitemap-0.xml", "utf8");
  const routes = Array.from(
    sitemap.matchAll(/<loc>([^<]+)<\/loc>/g),
    (match) => new URL(match[1]).pathname,
  );
  expect(routes.filter((path) => /^\/articles\/.+/.test(path)).sort()).toEqual(
    published,
  );
  expect(routes).toContain(optimizationPath);
  expect(routes).toContain("/topics/categories/llm-systems/inference/");
  expect(
    files.some((file) => file.startsWith("zh/") || file.startsWith("zh-CN/")),
  ).toBe(false);
  const index = JSON.parse(
    readFileSync("dist/pagefind/pagefind-entry.json", "utf8"),
  );
  expect(Object.keys(index.languages)).toEqual(["en"]);
  expect(index.languages.en.page_count).toBe(4);
  expect(readdirSync("dist/pagefind/fragment")).toHaveLength(4);
  expect(existsSync("dist/articles/speculative-decoding")).toBe(false);
  for (const file of files) {
    const body = readFileSync("dist/" + file, "utf8");
    expect(body, file).not.toMatch(
      /speculative[- ]decoding|proposalverification|inference[- ]experiments/i,
    );
    if (!file.endsWith(".html")) continue;
    const path = "/" + file.replace(/index.html$/, "");
    expect((await page.goto(path))?.status(), path).toBe(200);
    await expect(page.locator("h1")).toHaveCount(1);
    const catalog: CatalogItem[] = JSON.parse(
      (await page.locator("#articles-catalog").textContent())!,
    );
    expect(
      catalog.map((item) => item.id),
      path,
    ).toEqual(newestIds);
    expect(
      catalog.every((item) => !("draft" in item)),
      path,
    ).toBe(true);
    await expect(
      page.locator("#articles-catalog[data-pagefind-ignore]"),
    ).toHaveCount(1);
    const discovery = page.locator("#discovery-catalog[data-pagefind-ignore]");
    await expect(discovery).toHaveCount(1);
    const taxonomy = (await discovery.textContent())!;
    expect(taxonomy, path).not.toMatch(
      /draft|speculative[- ]decoding|proposalverification|inference[- ]experiments/i,
    );
    expect(JSON.parse(taxonomy), path).toContainEqual(
      expect.objectContaining({ kind: "series", url: seriesPath, count: 2 }),
    );
    await expect(
      page.locator("#knowledge-sidebar[data-pagefind-ignore]"),
    ).toHaveCount(1);
    await expect(page.locator("small.draft")).toHaveCount(0);
    await expect(page.locator("link[rel=canonical]")).toHaveAttribute(
      "href",
      /^https?:/,
    );
    await expect(page.locator('meta[property="og:title"]')).toHaveCount(1);
    if (path.startsWith("/articles/") && path !== "/articles/") {
      expect(
        JSON.parse(
          await page.locator('script[type="application/ld+json"]').innerText(),
        )["@type"],
      ).toBe("BlogPosting");
      await expect(page.locator("[data-pagefind-body]")).toHaveCount(1);
    } else await expect(page.locator("[data-pagefind-body]")).toHaveCount(0);
    await fits(page);
  }
  const rss = await request.get("/rss.xml");
  expect(rss.status()).toBe(200);
  const xml = await rss.text();
  expect(xml.match(/<item>/g)).toHaveLength(4);
  for (const path of published) expect(xml).toContain(path);
  expect((await request.get("/articles/speculative-decoding/")).status()).toBe(
    404,
  );
  expect((await page.goto("/missing-page/"))?.status()).toBe(404);
  await expect(page.locator("h1")).toHaveText("Page not found");
  await fits(page);
});
test("navigation, article order, taxonomy, series and archive", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator('.feature h2 a[href="/articles/reliable-agents/"]')
    .click();
  await expect(page.locator("h1")).toHaveText("Building Reliable AI Agents");
  await navigate(page, "Articles");
  const dates = await page
    .locator("article time")
    .evaluateAll((nodes) =>
      nodes.map((n) => Date.parse(n.getAttribute("datetime")!)),
    );
  expect(dates.length).toBeGreaterThanOrEqual(4);
  expect(dates).toEqual([...dates].sort((a, b) => b - a));
  await navigate(page, "Topics");
  await page
    .locator('main a[href="/topics/categories/machine-learning/"]')
    .click();
  await expect(page.locator("article h3")).toContainText([
    /Training Dynamics/,
    /Gradient Descent/,
  ]);
  await page
    .locator("article")
    .filter({ hasText: "Gradient Descent, Learning Rates" })
    .getByText("#Python")
    .click();
  await expect(page.locator("article h3")).toContainText([/Gradient Descent/]);
  await navigate(page, "Series");
  await page.locator("main").getByText("Neural Optimization").click();
  await expect(page.locator("ol h3")).toContainText([
    /Gradient Descent/,
    /Training Dynamics/,
  ]);
  await page.locator("ol h3 a").first().click();
  await page.locator("[rel=next]").click();
  await expect(page).toHaveURL(training);
  await page.locator("[rel=prev]").click();
  await expect(page).toHaveURL(gradient);
  await navigate(page, "Archive");
  await expect(page.locator("h2")).toContainText(["2026", "2025"]);
  await expect(page.locator(".archive-row time")).toHaveText([
    "DEC 16",
    "NOV 24",
    "OCT 08",
    "SEP 12",
  ]);
  await navigate(page, "About");
  await page.getByText("Interactive gradient descent").click();
  await expect(page).toHaveURL(gradient + "#experiment");
});
test("math, code, copy, contents and optimization dynamics", async ({
  page,
}) => {
  await page.goto(gradient);
  await expect(page.locator(".katex-display").first()).toBeVisible();
  await expect(page.locator(".astro-code span[style]").first()).toBeAttached();
  await expect(page.locator(".codebar")).toContainText("python");
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.getByText("Copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "def descend",
  );
  if (mobile(page)) await page.locator(".toc summary").click();
  await page.locator('.toc:visible a[href="#experiment"]').click();
  await expect(page).toHaveURL(gradient + "#experiment");
  const sim = page.locator(".simulator");
  await expect(page.locator("astro-island[ssr]")).toHaveCount(0);
  const status = sim.locator('strong[role="status"]');
  await expect(status).toHaveAttribute("aria-live", "polite");
  await expect(status).toHaveAttribute("aria-atomic", "true");
  const action = (name: string) =>
    sim.getByRole("button", { name, exact: true }).click();
  await action("Step");
  await expect(sim.locator("dd")).toHaveText(["1", "1.6", "1.28", "1.6"]);
  await sim.getByLabel(/Momentum/).fill("0.8");
  await action("Step");
  await action("Step");
  await expect(sim.locator("dd").nth(1)).toHaveText("0.96");
  await action("Play");
  await expect(sim.locator("dd").first()).not.toHaveText("2");
  await action("Pause");
  await action("Reset");
  await expect(sim.locator("dd").first()).toHaveText("0");
  await choose(sim.locator(".select-trigger"), "1");
  await sim.getByLabel(/Momentum/).fill("0");
  await sim.getByLabel(/Learning rate/).fill("0.5");
  await action("Step");
  await expect(status).toHaveText("Oscillating");
  await sim.getByLabel(/Learning rate/).fill("1");
  await action("Step");
  await action("Step");
  await expect(status).toHaveText("Diverging");
  await choose(sim.locator(".select-trigger"), "2");
  const plot = sim.locator('svg[role="img"]').first();
  const curve = plot.locator("polyline").first();
  expect(
    await curve.evaluate((el) => {
      const points = (el as SVGPolylineElement).points;
      return 210 - points.getItem(Math.floor(points.length / 2)).y;
    }),
  ).toBeGreaterThan(18);
  await expect(plot.locator("g[clip-path] line")).toHaveCount(1);
  await expect(plot.locator("clipPath rect")).toHaveAttribute("height", "200");
  await sim.getByLabel(/Initial/).fill("1");
  await expect(status).toHaveText("Converged");
  await fits(page);
});
test("warning callout uses a distinct icon, edge and surface in each theme", async ({
  page,
}) => {
  await page.goto(gradient);
  const warning = page.locator(".callout.warning");
  const icon = warning.locator(".callout-head svg");
  await expect(icon).toBeVisible();
  await expect(icon).toHaveAttribute("aria-hidden", "true");
  await expect(warning.locator(".callout-head strong")).toHaveText(
    "Check the neighborhood",
  );
  for (const theme of ["light", "dark"]) {
    await choose(page.locator("#theme"), theme);
    const colors = await warning.evaluate((el) => {
      const probe = document.createElement("span");
      el.append(probe);
      const token = (name: string) => {
        probe.style.color = "var(--" + name + ")";
        return getComputedStyle(probe).color;
      };
      const result = {
        edge: token("cue"),
        tint: token("warning-bg"),
        ink: token("ink"),
      };
      probe.remove();
      return result;
    });
    await expect(warning).toHaveCSS("border-left-color", colors.edge);
    await expect(icon).toHaveCSS("stroke", colors.edge);
    await expect(warning).toHaveCSS("background-color", colors.tint);
    await expect(warning).toHaveCSS("color", colors.ink);
  }
});

test("figures reserve space and localize loading labels before hydration", async ({
  page,
}) => {
  let resume!: () => void;
  const pending = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route(/\/(Chart|MermaidDiagram)\.[^/]+\.js$/, async (route) => {
    await pending;
    await route.continue();
  });
  try {
    await page.goto(training, { waitUntil: "domcontentloaded" });
    const labels = page.locator(
      ".figure-message[data-pagefind-ignore] span:visible",
    );
    await expect(labels).toHaveText(["Loading diagram…", "Loading chart…"]);
    for (const selector of [".mermaid-view", ".chart"]) {
      const graphic = page.locator(selector);
      await expect(graphic).toHaveAttribute("aria-busy", "true");
      expect((await graphic.boundingBox())!.height).toBeGreaterThanOrEqual(180);
    }
    await switchLanguage(page);
    await expect(labels).toHaveText(["正在渲染图表…", "正在渲染图表…"]);
  } finally {
    resume();
  }
});

for (const path of [training, "/articles/llm-inference/"]) {
  test(
    "responsive diagrams and theme persistence " + path,
    async ({ page }) => {
      await page.emulateMedia({ colorScheme: "light" });
      await page.goto(path);
      await expect(page.locator(".architecture:visible")).toHaveCount(1);
      const mermaid = page.locator(".mermaid-view svg");
      await page.locator(".mermaid-view").scrollIntoViewIfNeeded();
      await expect(mermaid).toBeVisible();
      const id = await mermaid.getAttribute("id");
      const chart = page.locator(".chart canvas");
      await page.locator(".chart").scrollIntoViewIfNeeded();
      await expect(chart).toBeVisible();
      for (const selector of [".mermaid-view", ".chart"]) {
        const graphic = page.locator(selector);
        const caption = graphic.locator("..").locator("figcaption");
        await expect(graphic).toHaveRole("img");
        await expect(graphic).toHaveAttribute("aria-busy", "false");
        await expect(graphic).toHaveAttribute(
          "aria-describedby",
          (await caption.getAttribute("id"))!,
        );
        await expect(graphic).toHaveAccessibleDescription(
          await caption.innerText(),
        );
      }
      await expect(page.locator(".figure-message")).toHaveCount(0);
      const theme = page.locator("#theme");
      await choose(theme, "dark");
      await expect(mermaid).not.toHaveAttribute("id", id!);
      await expect(mermaid).toBeVisible();
      await expect(chart).toBeVisible();
      expect(
        await chart.evaluate((el) => el.clientWidth > 0 && el.clientHeight > 0),
      ).toBe(true);
      expect(
        await page
          .locator(".mermaid-view")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      const colors = await page.evaluate(() => {
        const style = getComputedStyle(document.documentElement);
        const rgb = (token: string) => {
          const hex = style
            .getPropertyValue("--" + token)
            .trim()
            .slice(1);
          return (
            "rgb(" +
            hex
              .match(/../g)!
              .map((v) => parseInt(v, 16))
              .join(", ") +
            ")"
          );
        };
        return { paper: rgb("paper"), ink: rgb("ink"), line: rgb("line") };
      });
      await expect(mermaid.locator(".flowchart-link").first()).toHaveCSS(
        "stroke",
        colors.ink,
      );
      const box = (await mermaid.boundingBox())!;
      expect(box.width > box.height).toBe(!mobile(page));
      await chart.hover();
      const tooltip = page.locator(".chart-tooltip");
      await expect(tooltip).toBeVisible();
      await expect(tooltip).toHaveCSS("background-color", colors.paper);
      await expect(tooltip).toHaveCSS("border-top-color", colors.line);
      await expect(tooltip).toHaveCSS("color", colors.ink);
      await fits(page);
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await choose(theme, "light");
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
      await choose(theme, "system");
      await page.emulateMedia({ colorScheme: "dark" });
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await page.reload();
      await expect(theme).toHaveAttribute("value", "system");
    },
  );
}
test("Pagefind searches the published bodies only", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Control+k");
  const search = page.locator("#site-search").getByRole("searchbox");
  await expect(search).toBeFocused();
  await search.fill("deduplication");
  const articles = page.locator('#results a[data-kind="article"]');
  await expect(articles).toContainText([
    "Building Reliable AI Agents",
  ]);
  const snippet = articles.locator(".excerpt").first();
  await expect(snippet).toContainText(/deduplication/i);
  await expect(snippet.locator("*")).toHaveCount(0);
  await fits(page);
  await page.mouse.click(4, 4);
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.locator("#open").click();
  for (const query of [
    "Loading", "art", "article", "speculative", "draft",
    '"Speculative Decoding"', '"Proposalverification"', '"Acceptance and latency"',
  ]) {
    await search.fill(query);
    await expect(page.getByRole("status"), query).toHaveText("No results");
    await expect(articles, query).toHaveCount(0);
    await expect(page.locator("#results a"), query).toHaveCount(0);
  }
  for (const [query, count] of [
    ["optimization", 1], ["optimi", 1], ["rates", 2],
    ["gradient", 2], ["momentum", 2],
  ] as const) {
    await search.fill(query);
    await expect(articles, query).toHaveCount(count);
    await expect(articles.locator(".excerpt"), query).toHaveCount(count);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.locator("#open").click();
  await search.fill("momentum");
  await page.locator('#results a[href="/articles/gradient-descent/"]').click();
  await expect(page).toHaveURL(gradient);
});

test("both table formats fill the column and scroll locally", async ({
  page,
}) => {
  for (const path of [gradient, "/articles/reliable-agents/"]) {
    await page.goto(path);
    const wrapper = page.locator(".prose .table-wrap");
    await expect(wrapper).toBeVisible();
    const widths = await wrapper.evaluate((el) => ({
      column: el.closest(".prose")!.clientWidth,
      wrap: el.clientWidth,
      table: el.querySelector("table")!.offsetWidth,
    }));
    expect(widths.wrap).toBe(widths.column);
    expect(widths.table).toBe(widths.wrap);
    await fits(page);
  }
});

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

async function switchDialogLanguage(page: Page) {
  const trigger = page.locator("#site-search .language");
  const current = await page.locator("html").getAttribute("lang");
  await trigger.click();
  await page
    .locator(
      `#search-language-options [role="option"][data-value="${
        current === "zh-CN" ? "en" : "zh-CN"
      }"]`,
    )
    .click();
}

const sortMenu = {
  path: "/articles/",
  label: ["Sort by", "排序方式"],
  values: ["newest", "oldest", "updated", "reading"],
  en: [
    "Newest first",
    "Oldest first",
    "Recently updated",
    "Shortest reading time",
  ],
  zh: ["最新发布", "最早发布", "最近更新", "阅读时长（短→长）"],
};

for (const menu of [
  { ...sortMenu, selector: "#article-sort" },
  { ...sortMenu, selector: "#tree-sort" },
  {
    path: "/",
    selector: "#theme",
    label: ["Theme", "主题"],
    values: ["system", "light", "dark"],
    en: ["System", "Light", "Dark"],
    zh: ["跟随系统", "浅色", "深色"],
  },
  {
    path: gradient,
    selector: ".simulator .select-trigger",
    label: ["Objective", "目标函数"],
    values: ["0", "1", "2"],
    en: ["Quadratic · x²/2", "Steep bowl · 2x²", "Double well · (x² − 1)²/4"],
    zh: ["二次函数 · x²/2", "陡峭抛物线 · 2x²", "双势阱 · (x² − 1)²/4"],
  },
]) {
  test(`${menu.selector} supports pointer, keyboard and live translation`, async ({
    page,
  }) => {
    await page.goto(menu.path);
    if (menu.path === gradient) {
      await page.locator(".simulator").scrollIntoViewIfNeeded();
      await expect(page.locator("astro-island[ssr]")).toHaveCount(0);
    }
    const drawer = mobile(page) && menu.selector === "#tree-sort";
    if (drawer) await page.click("#sidebar-toggle");
    await expect(page.locator("select")).toHaveCount(0);
    const trigger = page.locator(menu.selector);
    await expect(trigger).toHaveRole("button");
    await expect(trigger).toHaveClass(/\bselect-trigger\b/);
    await expect(trigger).toHaveAttribute("aria-haspopup", "listbox");
    await expect(trigger).toHaveAttribute("aria-describedby", /.+/);
    await expect(trigger).toHaveAccessibleName(menu.label[0]);
    await expect(trigger).toHaveAccessibleDescription(menu.en[0]);
    await expect(trigger.locator(".select-value")).toHaveText(menu.en[0]);
    const panel = await selectPanel(trigger);
    await expect(panel).toHaveAttribute("popover", "auto");
    const options = panel.getByRole("option");
    const key = (name: string) => page.keyboard.press(name);
    const closed = async (index: number) => {
      await expect(panel).toBeHidden();
      await expect(trigger).toHaveAttribute("aria-expanded", "false");
      await expect(trigger).toHaveAttribute("value", menu.values[index]);
    };
    const selected = async (index: number) => {
      await expect(panel).toBeVisible();
      await expect(trigger).toHaveAttribute("aria-expanded", "true");
      await expect(options.nth(index)).toBeFocused();
      expect(
        await options.evaluateAll((rows) =>
          rows.map((row) => [
            row.getAttribute("data-value"),
            row.getAttribute("aria-selected"),
          ]),
        ),
      ).toEqual(menu.values.map((value, i) => [value, String(i === index)]));
    };
    const checkBounds = async () => {
      await expect(panel).toHaveCSS("position", "fixed");
      await panel.evaluate((el) =>
        Promise.all(
          el.getAnimations().map((animation) => animation.finished),
        ).then(() => undefined),
      );
      await expect(panel).toBeInViewport({ ratio: 1 });
      const box = (await panel.boundingBox())!;
      const { width, height } = page.viewportSize()!;
      expect(box.x).toBeGreaterThanOrEqual(7.5);
      expect(box.x + box.width).toBeLessThanOrEqual(width - 7.5);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      if (mobile(page)) {
        expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(
          44,
        );
        expect(
          await options.evaluateAll((rows) =>
            rows.every((row) => row.getBoundingClientRect().height >= 44),
          ),
        ).toBe(true);
      }
      await fits(page);
    };

    await closed(0);
    await trigger.click();
    await selected(0);
    await expect(panel).toHaveAccessibleName(menu.label[0]);
    await expect(options).toHaveText(menu.en);
    await checkBounds();
    await options.nth(1).click();
    await closed(1);
    await expect(trigger).toHaveAccessibleDescription(menu.en[1]);
    await expect(trigger.locator(".select-value")).toHaveText(menu.en[1]);

    await trigger.press("ArrowDown");
    await selected(1);
    await key("End");
    await expect(options.last()).toBeFocused();
    await key("Home");
    await expect(options.first()).toBeFocused();
    await key("ArrowDown");
    await expect(options.nth(1)).toBeFocused();
    await key("ArrowUp");
    await expect(options.first()).toBeFocused();
    await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
    await key("Escape");
    await closed(1);
    await expect(trigger).toBeFocused();

    await key("ArrowUp");
    await selected(1);
    await key("End");
    await key("Enter");
    await closed(menu.values.length - 1);
    await expect(trigger).toBeFocused();
    await key("Enter");
    await selected(menu.values.length - 1);
    await key("Home");
    await key("ArrowDown");
    await key("Space");
    await closed(1);
    await expect(trigger).toBeFocused();
    await key("Space");
    await selected(1);
    await key("Tab");
    await closed(1);
    await expect(trigger).not.toBeFocused();

    if (drawer) await page.click("#tree-close");
    await switchLanguage(page);
    if (drawer) await page.click("#sidebar-toggle");
    await expect(trigger).toHaveAccessibleName(menu.label[1]);
    await expect(trigger).toHaveAccessibleDescription(menu.zh[1]);
    await expect(trigger.locator(".select-value")).toHaveText(menu.zh[1]);
    await trigger.click();
    await selected(1);
    await expect(panel).toHaveAccessibleName(menu.label[1]);
    await expect(options).toHaveText(menu.zh);
    await checkBounds();
    await trigger.click();
    await closed(1);
  });
}

test("sidebar sort keeps keyboard focus visible across scroll and resize", async ({
  page,
}) => {
  await page.goto("/articles/");
  const toggle = page.locator("#sidebar-toggle");
  const sort = page.locator("#tree-sort");
  const panel = await selectPanel(sort);
  if (!mobile(page)) {
    await sort.click();
    await page.keyboard.press("End");
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(panel).toBeHidden();
    await expect(toggle).toBeFocused();
  }
  await toggle.click();
  await sort.click();
  await page.keyboard.press("End");
  const last = panel.getByRole("option").last();
  await page.setViewportSize({ width: 700, height: 320 });
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });
  await page.locator("#knowledge-sidebar").evaluate((rail) => {
    rail.scrollTop = 145;
  });
  await page.keyboard.press("Escape");
  await expect(sort).toBeFocused();
  await expect(sort).toBeInViewport({ ratio: 1 });
  const head = (await page.locator(".tree-head").boundingBox())!;
  expect((await sort.boundingBox())!.y).toBeGreaterThanOrEqual(head.y + head.height);
});

test("sort flips above a low trigger and dismisses outside", async ({ page }) => {
  await page.goto("/articles/");
  const sort = page.locator("#article-sort");
  const panel = await selectPanel(sort);
  const box = (await sort.boundingBox())!;
  await page.setViewportSize({
    width: page.viewportSize()!.width,
    height: Math.ceil(box.y + box.height + 12),
  });
  await sort.click();
  await expect(panel).toBeVisible();
  await expect.poll(async () => {
    const popup = (await panel.boundingBox())!;
    return popup.y + popup.height;
  }).toBeLessThanOrEqual((await sort.boundingBox())!.y);
  await page.mouse.click(2, 2);
  await expect(panel).toBeHidden();
  await expect(sort).toHaveAttribute("aria-expanded", "false");
});

test("theme and reading settings dismiss each other and use the active palette", async ({
  page,
}) => {
  await page.goto("/");
  const trigger = page.locator("#theme");
  const panel = await selectPanel(trigger);
  const reading = page.locator("#reading-panel");
  for (const theme of ["light", "dark"]) {
    await choose(trigger, theme);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.click("#reading-toggle");
    await expect(reading).toBeVisible();
    await trigger.click();
    await expect(reading).toBeHidden();
    await expect(panel).toBeVisible();
    const colors = await panel.evaluate((el) => {
      const probe = document.createElement("span");
      el.append(probe);
      const color = (token: string) => {
        probe.style.color = `var(--${token})`;
        return getComputedStyle(probe).color;
      };
      const result = [
        color("surface-floating-glass"),
        color("border-subtle"),
        color("accent"),
      ];
      probe.remove();
      return result;
    });
    for (const overlay of [reading, panel]) {
      await expect(overlay).toHaveCSS("background-color", colors[0]);
      await expect(overlay).toHaveCSS("backdrop-filter", "blur(12px) saturate(1.12)");
    }
    await expect(panel).toHaveCSS("border-top-color", colors[1]);
    const selected = panel.getByRole("option", { selected: true });
    await expect(selected).toHaveAttribute("data-value", theme);
    await expect(selected).toHaveCSS("color", colors[2]);
    await expect(selected).toHaveCSS("font-weight", "600");
    await expect(selected.locator("svg:visible")).toHaveCount(2);
    await fits(page);
    await page.click("#reading-toggle");
    await expect(panel).toBeHidden();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(reading).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(reading).toBeHidden();
  }
});

test("locale changes chrome in place and persists across routes", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".mast .language")).toHaveAccessibleName(
    "Interface language: EN",
  );
  await switchLanguage(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  expect(await page.evaluate(() => localStorage.getItem("locale"))).toBe(
    "zh-CN",
  );
  await page.reload();
  await expect(page.locator("#nav a")).toHaveText([
    "首页",
    "文章",
    "主题",
    "系列",
    "归档",
    "关于",
  ]);
  await expect(page.locator(".mast .language")).toHaveAccessibleName(
    "界面语言：中文",
  );
  await expect(
    (await selectPanel(page.locator("#theme"))).locator('[role="option"]'),
  ).toHaveText(["跟随系统", "浅色", "深色"]);
  await expect(page.locator(".intro p")).toHaveText(
    "一本关于技术、研究、思想与交互式学习的个人期刊。",
  );
  await expect(page.locator(".feature time").first()).toHaveText(
    "2026年12月16日",
  );
  await expect(page.locator(".feature small").first()).toHaveText("示例");
  await expect(page.locator(".feature h2").first()).toHaveText(
    "Building Reliable AI Agents",
  );
  for (const [path, en, zh, detail] of [
    ["/articles/", "Articles", "文章", "分钟阅读"],
    ["/topics/", "Topics", "主题", "分类"],
    ["/series/", "Series", "系列", "2 章"],
    ["/archive/", "Archive", "归档", "12月"],
    ["/about/", "About", "关于", "我写作，是为了理解 AI 系统如何运作"],
    ["/missing-page/", "Page not found", "页面未找到", "浏览文章 →"],
  ]) {
    await page.goto(path);
    const canonical = await page
      .locator("link[rel=canonical]")
      .getAttribute("href");
    await expect(page.locator("h1")).toHaveText(zh);
    await expect(page.locator("main")).toContainText(detail);
    await expect(page).toHaveTitle(zh + " · Sevenzane Journal");
    await switchLanguage(page);
    await expect(page.locator("h1")).toHaveText(en);
    await expect(page).toHaveTitle(en + " · Sevenzane Journal");
    await expect(page).toHaveURL(path);
    await switchLanguage(page);
    await expect(page.locator("link[rel=canonical]")).toHaveAttribute(
      "href",
      canonical!,
    );
  }
  await page.goto("/topics/tags/python/");
  await expect(page.locator(".breadcrumb a").first()).toHaveText("主题");
  await expect(page.locator("h1")).toHaveText("Python");
  await page.goto("/series/neural-optimization/");
  await expect(page.locator("ol .row").first()).toContainText("第 1 部分");
  await page.goto("/articles/reliable-agents/");
  await expect(page.locator(".meta")).toContainText("更新于 2026年12月19日");
  await expect(page.locator(".prose")).toContainText(
    "An agent opens an issue.",
  );
  await expect(page.locator(".prose")).toHaveAttribute("lang", "en");
  await page.goto(training);
  await expect(page.locator("[rel=prev]")).toContainText("上一章");
});

test.describe("Chinese browser first visit", () => {
  test.use({ locale: "zh-CN", timezoneId: "America/Los_Angeles" });
  test("first visible simulator controls are Chinese", async ({ page }) => {
    await page.goto(gradient);
    const simulator = page.locator(".simulator");
    const labels = await simulator.evaluate((element) => {
      element.scrollIntoView({ block: "center" });
      return new Promise<string[]>((resolve) => {
        const inspect = () => {
          if (getComputedStyle(element).visibility !== "visible") {
            requestAnimationFrame(inspect);
            return;
          }
          resolve(
            Array.from(
              element.querySelectorAll<HTMLButtonElement>(".actions button"),
              (button) => button.innerText.trim(),
            ),
          );
        };
        requestAnimationFrame(inspect);
      });
    });
    expect(labels).toEqual(["单步", "播放", "重置"]);
    await expect(simulator).toHaveAccessibleName("梯度下降模拟器");
  });
  test("initial locale, UTC dates and saved English override", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const inspect = () => {
        const heading = document.querySelector("h1");
        if (
          !heading ||
          !heading.getClientRects().length ||
          getComputedStyle(heading).visibility !== "visible"
        )
          return requestAnimationFrame(inspect);
        document.documentElement.dataset.firstHeading =
          heading.textContent?.trim();
      };
      requestAnimationFrame(inspect);
    });
    await page.goto("/articles/");
    await expect(page.locator("html")).toHaveAttribute(
      "data-first-heading",
      "文章",
    );
    await expect(page.locator("time").first()).toHaveText("2026年12月16日");
    await switchLanguage(page);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute(
      "data-first-heading",
      "Articles",
    );
    await expect(page.locator("time").first()).toHaveText("Dec 16, 2026");
    await page.evaluate(() => localStorage.setItem("locale", "invalid"));
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  });
});
test("copy feedback and live simulator survive locale changes", async ({
  page,
}) => {
  await page.goto(gradient);
  const prose = page.locator(".prose > p").first();
  const english = await prose.innerText();
  const title = await page.title();
  await switchLanguage(page);
  await expect(page).toHaveTitle(title);
  await expect(prose).toHaveText(english, { useInnerText: true });
  await expect(page.locator("h1")).toHaveText(
    "Gradient Descent, Learning Rates, and Momentum",
  );
  await expect(page.locator(".toc:visible")).toContainText("本页目录");
  await expect(page.locator("[rel=next]")).toContainText("下一章");
  const copy = page.locator(".codebar button");
  await expect(page.locator(".codebar")).toHaveAttribute("lang", "zh-CN");
  await expect(copy).toHaveText("复制");
  await copy.click();
  await expect(copy).toHaveText("已复制");
  await switchLanguage(page);
  await expect(copy).toHaveText("Copied");
  await expect(copy).toHaveText("Copy");
  const sim = page.locator(".simulator");
  await sim.scrollIntoViewIfNeeded();
  await expect(page.locator("astro-island[ssr]")).toHaveCount(0);
  const step = sim.locator(".actions button").first();
  await step.click();
  await step.click();
  const stats = sim.locator("dd");
  await expect(stats).toHaveText(["2", "1.28", "0.8192", "1.28"]);
  const rate = await sim.locator("input").first().elementHandle();
  await switchLanguage(page);
  await expect(sim).toHaveAccessibleName("梯度下降模拟器");
  await expect(sim.locator(".actions button")).toHaveText([
    "单步",
    "播放",
    "重置",
  ]);
  await expect(sim.locator("strong")).toHaveText("运行中");
  await expect(stats).toHaveText(["2", "1.28", "0.8192", "1.28"]);
  expect(await rate.evaluate((el) => el.isConnected)).toBe(true);
  await choose(sim.locator(".select-trigger"), "1");
  await sim.getByLabel(/学习率/).fill("0.05");
  await sim.getByLabel(/动量/).fill("0.8");
  await sim.getByLabel(/初始值/).fill("1.5");
  await sim.getByText("播放").click();
  await switchLanguage(page);
  await expect(sim.getByText("Pause")).toBeVisible();
  await expect(stats.first()).not.toHaveText("0");
  await sim.getByText("Pause").click();
  await expect(sim.locator(".select-trigger")).toHaveAttribute("value", "1");
  await expect(sim.getByLabel(/Learning rate/)).toHaveValue("0.05");
  await expect(sim.getByLabel(/Momentum/)).toHaveValue("0.8");
  await expect(sim.getByLabel(/Initial/)).toHaveValue("1.5");
});
test("open search preserves query, hits and IME composition", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#open").click();
  const query = page.locator("#site-search").getByRole("searchbox");
  await query.fill("momentum");
  await expect(page.getByRole("status")).toHaveText("2 found");
  const hrefs = await page
    .locator("#results a")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
  const titles = await page.locator("#results strong").allInnerTexts();
  await expect(page.locator("#results [data-minutes]").first()).toHaveText(
    /\d+ min read/,
  );
  const toggle = page.locator("dialog .language");
  await expect(toggle).toHaveAttribute("title", "Interface language: EN");
  await expect(toggle).toHaveAccessibleName("Interface language: EN");
  await switchDialogLanguage(page);
  await expect(toggle).toHaveAttribute("title", "界面语言：中文");
  await expect(toggle).toHaveAccessibleName("界面语言：中文");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("找到 2 条结果");
  await expect(query).toHaveAttribute("placeholder", "搜索文章、主题和标题…");
  await expect(query).toHaveValue("momentum");
  expect(
    await page
      .locator("#results a")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))),
  ).toEqual(hrefs);
  expect(await page.locator("#results strong").allInnerTexts()).toEqual(titles);
  await expect(page.locator("#results [data-minutes]").first()).toHaveText(
    /分钟阅读/,
  );
  await query.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(page.getByRole("dialog")).toBeVisible();
  await query.fill('"Proposalverification"');
  await expect(page.getByRole("status")).toHaveText("未找到结果");
  await page
    .getByRole("button", { name: "用 Esc 关闭", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeHidden();
});
test("both languages fit light and dark layouts", async ({ page }) => {
  test.slow();
  const sizes = mobile(page)
    ? [
        [390, 844],
        [320, 568],
      ]
    : [
        [1440, 900],
        [931, 900],
      ];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    for (const path of [
      "/",
      gradient,
      "/articles/reliable-agents/",
      "/topics/",
      machineLearning,
      optimizationPath,
      "/topics/tags/llms/",
      seriesPath,
      "/about/",
    ]) {
      await page.goto(path);
      if (path === gradient) {
        await page.locator(".simulator").scrollIntoViewIfNeeded();
        await expect(page.locator("astro-island[ssr]")).toHaveCount(0);
      }
      for (const mode of ["light", "dark"]) {
        await choose(page.locator("#theme"), mode);
        for (const locale of ["en", "zh-CN"]) {
          await expect(page.locator("html")).toHaveAttribute("lang", locale);
          await fits(page);
          expect(
            await page
              .locator(".mast .wrap")
              .evaluate((el) => el.scrollWidth <= el.clientWidth),
          ).toBe(true);
          const size = await page.locator(".mast .language").boundingBox();
          expect(Math.min(size!.width, size!.height)).toBeGreaterThanOrEqual(
            44,
          );
          if (path.startsWith("/topics/")) {
            if (width < 1280) await page.click("#sidebar-toggle");
            const tree = page.locator("#knowledge-sidebar");
            await expect(tree).toBeVisible();
            expect(
              await tree.evaluate(
                (rail) => rail.scrollWidth <= rail.clientWidth,
              ),
              [path, width, mode, locale].join(" "),
            ).toBe(true);
            if (width < 1280) await page.keyboard.press("Escape");
          }
          await switchLanguage(page);
        }
      }
    }
  }
});

test("reading panel translates live and restores keyboard focus", async ({
  page,
}) => {
  await page.goto("/");
  const toggle = page.locator("#reading-toggle");
  const panel = page.locator("#reading-panel");
  await toggle.click();
  await expect(toggle).toHaveAccessibleName("Display settings (Aa)");
  await expect(panel).toHaveAccessibleName("Display settings");
  await expect(panel.getByRole("slider", { name: "Content width" })).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(panel).toBeHidden();
  await toggle.click();
  await page.mouse.click(2, 120);
  await expect(panel).toBeHidden();
  await toggle.click();
  await switchLanguage(page);
  await expect(panel).toBeVisible();
  await expect(toggle).toHaveAccessibleName("显示设置 (Aa)");
  await expect(panel).toHaveAccessibleName("显示设置");
  await expect(panel.getByRole("slider")).toHaveCount(2);
  await expect(panel.locator("label:visible")).toHaveText([
    "内容宽度",
    "字号",
  ]);
  await expect(panel.locator("[data-mode-width]")).toHaveText([
    "窄",
    "中",
    "宽",
    "铺满",
  ]);
  await expect(page.locator("#reading-reset")).toHaveText("恢复全部默认设置");
  await switchLanguage(page);
  await panel.getByRole("slider", { name: "Font size" }).focus();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await page.locator("#reading-close").click();
  await expect(panel).toBeHidden();
});

test("reading widths resize the article and directory", async ({ page }) => {
  for (const path of [gradient, "/articles/"]) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    await page.click("#reading-toggle");
    let last = [0, 0];
    for (const width of ["narrow", "medium", "wide"]) {
      const button = page.locator(`[data-mode-width="${width}"]`);
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("html")).toHaveAttribute("data-width", width);
      const sizes = await page
        .locator("main.wrap, .prose, .narrow")
        .evaluateAll((nodes) => nodes.map((n) => n.clientWidth));
      expect(sizes).toHaveLength(2);
      if (!mobile(page))
        sizes.forEach((size, i) => expect(size).toBeGreaterThan(last[i]));
      last = sizes;
      expect(
        await page
          .locator(".mast .wrap")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await fits(page);
    }
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-width", "wide");
  }
});

test("reading controls step, persist before paint and reset", async ({
  page,
}) => {
  await page.goto(gradient);
  const base = mobile(page) ? 18 : 19;
  const paragraph = page.locator(".prose p").first();
  const font = page.locator("#fontScale");
  const leading = page.locator("#leading");
  const output = page.locator("#reading-panel output");
  const metrics = async (scale: number, height: number) => {
    const [size, line] = await paragraph.evaluate((el) => {
      const css = getComputedStyle(el);
      return [parseFloat(css.fontSize), parseFloat(css.lineHeight)];
    });
    expect(size).toBeCloseTo(base * scale);
    expect(line).toBeCloseTo(base * scale * height);
  };
  await page.click("#reading-toggle");
  await page.locator("#reading-panel").evaluate(async (panel) => {
    await Promise.all(
      panel.getAnimations().map((animation) => animation.finished),
    );
  });
  for (const slider of [font, leading]) {
    for (const [key, deltaY] of [
      ["Home", 100],
      ["End", -100],
    ] as const) {
      await slider.press(key);
      const passed = await slider.evaluate(
        (el, deltaY) =>
          el.dispatchEvent(
            new WheelEvent("wheel", {
              deltaY,
              bubbles: true,
              cancelable: true,
            }),
          ),
        deltaY,
      );
      expect(passed).toBe(true);
    }
  }
  await page.click("#reading-reset");
  await page.click('[data-mode-width="wide"]');
  await font.press("Home");
  await expect(output.first()).toHaveText("85%");
  await metrics(0.85, 1.8);
  await page.getByRole("button", { name: "Increase font size" }).click();
  await expect(font).toHaveValue("0.9");
  await page.getByRole("button", { name: "Decrease font size" }).click();
  await expect(font).toHaveValue("0.85");
  await font.press("End");
  await expect(output.first()).toHaveText("130%");
  await metrics(1.3, 1.8);
  // The sample article has no H3. Measure one in the same prose context.
  const sizes = await paragraph.evaluate((body) => {
    const heading = document.createElement("h3");
    body.before(heading);
    const size = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
    const result = {
      h1: size(document.querySelector(".reader h1")!),
      h2: size(document.querySelector(".prose h2")!),
      h3: size(heading),
      body: size(body),
    };
    heading.remove();
    return result;
  });
  expect(sizes.h1).toBeGreaterThan(sizes.h2);
  expect(sizes.h2).toBeGreaterThan(sizes.h3);
  expect(sizes.h3).toBeGreaterThan(1.2 * sizes.body);
  await fits(page);
  await font.hover();
  await page.mouse.wheel(0, 100);
  await expect(output.first()).toHaveText("125%");
  await leading.hover();
  await page.mouse.wheel(0, -100);
  await expect(output.last()).toHaveText("1.85");
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await metrics(1.25, 1.85);
  await page.addInitScript(() => {
    function sample() {
      if (!document.querySelector("main")) return requestAnimationFrame(sample);
      const root = document.documentElement;
      root.dataset.firstPrefs = [
        root.dataset.width,
        root.style.getPropertyValue("--font-scale"),
        root.style.getPropertyValue("--reading-leading"),
      ].join("/");
    }
    requestAnimationFrame(sample);
  });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute(
    "data-first-prefs",
    "wide/1.25/1.85",
  );
  await metrics(1.25, 1.85);
  await page.click("#reading-toggle");
  await expect(output).toHaveText(["125%", "1.85"]);
  await page.click("#reading-reset");
  await expect(output).toHaveText(["100%", "1.80"]);
  await metrics(1, 1.8);
  await expect(page.locator("html")).toHaveAttribute("data-width", "medium");
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("sz:user-prefs:v1")!),
    ),
  ).toEqual({ version: 1, fontScale: 1, leading: 1.8, layouts: expect.objectContaining({ reader: { width: "medium", measure: 740 } }) });
  await page.evaluate(() =>
    localStorage.setItem(
      "sz:user-prefs:v1",
      JSON.stringify({ version: 1, fontScale: 9, leading: 0, layouts: { reader: { width: "invalid", measure: 740 } } }),
    ),
  );
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute(
    "data-first-prefs",
    "medium/1.3/1.5",
  );
  await page.evaluate(() => localStorage.setItem("sz:user-prefs:v1", "{"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute(
    "data-first-prefs",
    "medium/1/1.8",
  );
});

test("wide layout and open reading panel fit at maximum scale", async ({
  page,
}) => {
  test.slow();
  await page.addInitScript(() =>
    localStorage.setItem(
      "sz:user-prefs:v1",
      JSON.stringify({ version: 1, fontScale: 1.3, leading: 2.2, layouts: { reader: { width: "wide", measure: 900 } } }),
    ),
  );
  for (const [width, height] of mobile(page)
    ? [
        [390, 844],
        [320, 568],
      ]
    : [
        [1440, 900],
        [931, 900],
      ]) {
    await page.setViewportSize({ width, height });
    for (const path of ["/", "/articles/", gradient]) {
      await page.goto(path);
      for (const mode of ["light", "dark"]) {
        await choose(page.locator("#theme"), mode);
        await page.click("#reading-toggle");
        for (const lang of ["en", "zh-CN"]) {
          await expect(page.locator("html")).toHaveAttribute("lang", lang);
          await expect(page.locator("#fontScale")).toHaveValue("1.3");
          await fits(page);
          const panel = page.locator("#reading-panel");
          await expect(panel).toBeInViewport({ ratio: 1 });
          for (const selector of [".mast .wrap", "#reading-panel"]) {
            expect(
              await page
                .locator(selector)
                .evaluate((el) => el.scrollWidth <= el.clientWidth),
              selector,
            ).toBe(true);
          }
          const box = await page.locator("#reading-toggle").boundingBox();
          expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
          await switchLanguage(page);
        }
        await page.keyboard.press("Escape");
      }
    }
  }
});

const newestIds = [
  "reliable-agents",
  "training-dynamics",
  "gradient-descent",
  "llm-inference",
];
const articleIds = (page: Page) =>
  page
    .locator(".article-list article:visible")
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute("data-article-id")),
    );

test.describe("static article directory", () => {
  test.use({ javaScriptEnabled: false });
  test("subcategory HTML marks its parent before the tree controller runs", async ({
    page,
  }) => {
    await page.goto(optimizationPath);
    await expectOptimizationTree(page.locator("#knowledge-sidebar"));
  });

  test("overview HTML contains only its own articles without JavaScript", async ({
    page,
  }) => {
    for (const path of [
      machineLearning,
      optimizationPath,
      "/topics/tags/optimization/",
    ]) {
      await page.goto(path);
      await expect(page.locator(".article-filters")).toBeHidden();
      expect(await articleIds(page)).toEqual([
        "training-dynamics",
        "gradient-descent",
      ]);
    }
  });

  test("publishes only the complete newest-first list and public catalog", async ({
    page,
  }) => {
    await page.goto("/articles/?tags=python");
    await expect(page.locator("#article-filters")).toBeHidden();
    await expect(page.locator("#sidebar-toggle")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(await articleIds(page)).toEqual(newestIds);
    const catalog: CatalogItem[] = JSON.parse(
      (await page.locator("#articles-catalog").textContent())!,
    );
    expect(catalog.map((item) => item.id)).toEqual(newestIds);
    expect(catalog.every((item) => !("draft" in item))).toBe(true);
    expect(
      catalog.map(({ subcategory, subcategorySlug }) => [
        subcategory,
        subcategorySlug,
      ]),
    ).toEqual([
      [undefined, undefined],
      ["Optimization", "optimization"],
      ["Optimization", "optimization"],
      ["Inference", "inference"],
    ]);
    expect(catalog[0].updatedAt).toBe(Date.UTC(2026, 11, 19));
    expect(catalog[1].updatedAt).toBe(catalog[1].publishedAt);
    // The sample subcategory names also occur in tags and series titles.
    const items = catalog.map((item) =>
      item.subcategorySlug === "optimization"
        ? {
            ...item,
            subcategory: "Numerical Methods",
            subcategorySlug: "numerical-methods",
          }
        : item,
    );
    for (const filter of [
      { query: "numerical methods" },
      { subcategory: "numerical-methods" },
    ]) {
      expect(
        filterCatalog(items, { ...DEFAULT_FILTER, ...filter }).map(
          (item) => item.id,
        ),
      ).toEqual(newestIds.slice(1, 3));
    }
    expect(await page.locator("main").innerHTML()).not.toMatch(
      /proposalverification|inference[- ]experiments|speculative[- ]decoding/i,
    );
  });
});

test("Topics separates nested categories from tags and links both ways", async ({
  page,
}) => {
  await page.goto("/topics/");
  const categories = page.locator("#categories");
  const group = categories
    .locator("ul > li")
    .filter({ has: page.locator(`a[href="${machineLearning}"]`) });
  const child = group.locator(`ul a[href="${optimizationPath}"]`);
  await expect(group.locator(".category-count")).toHaveText("2");
  await expect(child).toContainText("Optimization");
  await expect(
    categories.locator('a[href="/topics/categories/llm-systems/inference/"]'),
  ).toContainText("Inference");
  await expect(
    categories.locator('a[href="/topics/categories/ai-agents/"]'),
  ).toContainText("AI Agents");
  await expect(
    page.locator('#tags a[href="/topics/tags/optimization/"]'),
  ).toBeVisible();
  await child.click();
  await expect(page).toHaveURL(optimizationPath);
  await page.locator(`.breadcrumb a[href="${machineLearning}"]`).click();
  await expect(page).toHaveURL(machineLearning);
  const children = page.locator("#subcategories");
  await expect(children).toContainText("Subcategories");
  await expect(children).toContainText("2");
  await switchLanguage(page);
  await expect(children).toContainText("子分类");
  await children.locator(`a[href="${optimizationPath}"]`).click();
  await expect(page).toHaveURL(optimizationPath);
  await page.locator(`.article-list h3 a[href="${gradient}"]`).click();
  await expect(page).toHaveURL(gradient);
  for (const path of [machineLearning, optimizationPath]) {
    await expect(page.locator(`.breadcrumb a[href="${path}"]`)).toBeVisible();
  }
  // The article header keeps the taxonomy in the breadcrumb only.
  await expect(
    page.locator("[data-pagefind-body] .meta .category-path"),
  ).toHaveCount(0);
  await page.goto("/topics/categories/ai-agents/");
  await expect(page.locator("#subcategories")).toHaveCount(0);
  await expect(page.locator(".article-filters [data-subcategory]")).toHaveCount(
    0,
  );
  expect(await articleIds(page)).toEqual(["reliable-agents"]);
});

for (const path of [machineLearning, optimizationPath]) {
  test(`scoped facets, search, sort and reset on ${path}`, async ({ page }) => {
    await page.goto(
      path + "?category=ai-agents&subcategory=inference&tags=llms",
    );
    await expect(page).toHaveURL(path);
    await expect(page.locator("main h2").last()).toHaveText("Articles");
    const bar = page.locator(".article-filters");
    const query = bar.getByRole("searchbox");
    const sort = bar.locator(".select-trigger");
    const ids = ["training-dynamics", "gradient-descent"];
    await openFacets(page);
    await expect(bar.locator("[data-category]")).toHaveCount(0);
    // One subcategory already covers every scoped post, so it adds no facet.
    await expect(bar.locator("[data-subcategory]")).toHaveCount(0);
    await expect(bar.locator("[data-tag]")).toHaveCount(3);
    for (const tag of ["deep-learning", "optimization", "python"]) {
      await expect(bar.locator(`[data-tag="${tag}"]`)).toBeVisible();
    }
    expect(await articleIds(page)).toEqual(ids);
    await expect(bar.getByRole("status")).toHaveText("Showing 2 of 2");
    await choose(sort, "oldest");
    expect(await articleIds(page)).toEqual([...ids].reverse());
    await query.fill("cosine");
    await expect(page).toHaveURL(path + "?q=cosine&sort=oldest");
    expect(await articleIds(page)).toEqual(["training-dynamics"]);
    await query.fill("");
    const python = bar.locator('[data-tag="python"]');
    await python.click();
    await expect(page).toHaveURL(
      path + "?tags=python&sort=oldest",
    );
    await page.reload();
    await expect(python).toHaveAttribute("aria-pressed", "true");
    await expect(sort).toHaveAttribute("value", "oldest");
    expect(await articleIds(page)).toEqual(["gradient-descent"]);
    await query.fill("cosine");
    expect(await articleIds(page)).toEqual([]);
    await bar.locator(".reset-filters").click();
    await expect(page).toHaveURL(path + "?sort=oldest");
    expect(await articleIds(page)).toEqual([...ids].reverse());
    await expect(sort).toHaveAttribute("value", "oldest");
    await query.fill("momentum");
    expect(await articleIds(page)).toEqual(["gradient-descent"]);
    await bar.locator(".clear-filters").click();
    await expect(page).toHaveURL(path + "?sort=oldest");
    expect(await articleIds(page)).toEqual([...ids].reverse());
  });
}

test("overview filters preserve unrelated parameters and anchors", async ({ page }) => {
  const path = machineLearning + "?ref=feed";
  await page.goto(path + "&category=machine-learning#subcategories");
  await expect(page).toHaveURL(path + "#subcategories");
  const bar = page.locator(".article-filters");
  await bar.getByRole("searchbox").fill("cosine");
  await expect(page).toHaveURL(path + "&q=cosine#subcategories");
  await bar.locator(".clear-filters").click();
  await expect(page).toHaveURL(path + "#subcategories");
});

test("tag overview keeps its scope through search, order and reload", async ({
  page,
}) => {
  const path = "/topics/tags/llms/";
  await page.goto(path + "?tags=python");
  await expect(page).toHaveURL(path);
  const bar = page.locator(".article-filters");
  const ids = ["reliable-agents", "llm-inference"];
  expect(await articleIds(page)).toEqual(ids);
  await choose(bar.locator(".select-trigger"), "oldest");
  expect(await articleIds(page)).toEqual([...ids].reverse());
  await bar.getByRole("searchbox").fill("prefill");
  await expect(page).toHaveURL(path + "?q=prefill&sort=oldest");
  await page.reload();
  await expect(bar.getByRole("searchbox")).toHaveValue("prefill");
  expect(await articleIds(page)).toEqual(["llm-inference"]);
  await bar.locator(".clear-filters").click();
  await expect(page).toHaveURL(path + "?sort=oldest");
  expect(await articleIds(page)).toEqual([...ids].reverse());
});

test("catalog sorting, category, AND tags and keyword intersection", async ({
  page,
}) => {
  await page.goto("/articles/");
  const bar = page.locator("#article-filters");
  await openFacets(page);
  const sort = bar.locator("#article-sort");
  await expect(sort).toHaveAccessibleName("Sort by");
  const query = bar.getByRole("searchbox");
  const clear = bar.getByRole("button", { name: "Clear filters" });
  await expect(clear).toBeDisabled();
  await expect(bar.getByRole("status")).toHaveText("Showing 4 of 4");
  expect(await articleIds(page)).toEqual(newestIds);
  await choose(sort, "oldest");
  expect(await articleIds(page)).toEqual([...newestIds].reverse());
  await choose(sort, "updated");
  expect(await articleIds(page)).toEqual(newestIds);
  const pill = bar.locator('[data-tag="python"]');
  await pill.hover();
  await expect(pill).toHaveCSS("text-decoration-line", "none");
  await choose(sort, "reading");
  await expect(sort).toHaveText("Shortest reading time");
  expect(await articleIds(page)).toEqual([...newestIds.slice(1), newestIds[0]]);
  const minutes = await page
    .locator("#article-list .meta > span")
    .filter({ hasText: /min read/ })
    .evaluateAll((nodes) =>
      nodes.map((n) => Number(n.textContent.match(/(\d+) min read/)![1])),
    );
  expect(minutes).toEqual([...minutes].sort((a, b) => a - b));
  await choose(sort, "newest");
  await query.fill("  NEURAL optimization ");
  expect(await articleIds(page)).toEqual(newestIds.slice(1, 3));
  await query.fill("tool contracts");
  expect(await articleIds(page)).toEqual(["reliable-agents"]);
  await clear.click();
  await bar.locator('[data-category="ai-agents"]').click();
  expect(await articleIds(page)).toEqual(["reliable-agents"]);
  await bar.locator('[data-category="machine-learning"]').click();
  await expect(bar.locator('[data-category="ai-agents"]')).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await bar.locator('[data-tag="optimization"]').click();
  expect(await articleIds(page)).toEqual(newestIds.slice(1, 3));
  await bar.locator('[data-tag="python"]').click();
  expect(await articleIds(page)).toEqual(["gradient-descent"]);
  await choose(sort, "oldest");
  await expect(page).toHaveURL(
    /\/articles\/\?category=machine-learning&tags=optimization,python&sort=oldest$/,
  );
  await page.reload();
  await expect(sort).toHaveAttribute("value", "oldest");
  await expect(bar.locator('[aria-pressed="true"]')).toHaveText([
    /Machine Learning/,
    /^#Optimization\s*2$/,
    /^#Python\s*1$/,
  ]);
  expect(await articleIds(page)).toEqual(["gradient-descent"]);
  await query.fill("Momentum");
  await page.reload();
  await expect(query).toHaveValue("Momentum");
  expect(await articleIds(page)).toEqual(["gradient-descent"]);
  await query.fill("training");
  expect(await articleIds(page)).toEqual([]);
  await expect(bar.getByRole("status")).toHaveText("Showing 0 of 4");
  await expect(bar).toContainText("No matching articles.");
  await switchLanguage(page);
  await expect(query).toHaveAttribute("placeholder", "筛选文章…");
  await expect(sort).toHaveAccessibleName("排序方式");
  await expect((await selectPanel(sort)).locator('[role="option"]')).toHaveText(
    ["最新发布", "最早发布", "最近更新", "阅读时长（短→长）"],
  );
  await expect(bar.getByRole("status")).toHaveText("显示 0 / 4 篇");
  await expect(bar).toContainText("没有符合条件的文章。");
  await expect(bar.locator('[aria-pressed="true"]')).toHaveText([
    /Machine Learning/,
    /^#Optimization\s*2$/,
    /^#Python\s*1$/,
  ]);
  await expect(sort).toHaveAttribute("value", "oldest");
  await expect(query).toHaveValue("training");
  await bar.getByRole("button", { name: "重置筛选" }).click();
  await expect(page).toHaveURL(/\/articles\/\?sort=oldest$/);
  await expect(bar.getByRole("status")).toHaveText("显示 4 / 4 篇");
  await expect(sort).toHaveAttribute("value", "oldest");
  await expect(query).toHaveValue("");
  expect(await articleIds(page)).toEqual([...newestIds].reverse());
});

test("catalog ignores invalid parameters, waits for IME and restores history", async ({
  page,
}) => {
  await page.goto(
    "/articles/?category=missing&tags=llms,llms,unknown&sort=wrong",
  );
  const bar = page.locator("#article-filters");
  const input = bar.getByRole("searchbox");
  await openFacets(page);
  await expect(bar.locator("#article-sort")).toHaveAttribute("value", "newest");
  await expect(bar.locator('[data-category=""]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await articleIds(page)).toEqual(["reliable-agents", "llm-inference"]);
  await input.evaluate((el: HTMLInputElement) => {
    el.value = "cache";
    el.dispatchEvent(
      new InputEvent("input", { bubbles: true, isComposing: true }),
    );
  });
  expect(await articleIds(page)).toHaveLength(2);
  await input.dispatchEvent("compositionend");
  expect(await articleIds(page)).toEqual(["llm-inference"]);
  await expect(page).toHaveURL(/\?q=cache&tags=llms$/);
  await page.evaluate(() => history.pushState(null, "", "?q=cache&tags=llms"));
  await bar.locator(".clear-filters").click();
  await page.goBack();
  await expect(input).toHaveValue("cache");
  await expect(bar.locator('[data-tag="llms"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await articleIds(page)).toEqual(["llm-inference"]);
  await bar.locator('[data-tag="llms"]').click();
  await expect(page).toHaveURL(/\?q=cache$/);
});

test("article controls fit every reading width, theme and locale", async ({
  page,
}) => {
  test.slow();
  await page.goto("/articles/");
  const bar = page.locator("#article-filters");
  await openFacets(page);
  await bar.locator('[data-tag="optimization"]').click();
  for (const [width, height] of mobile(page)
    ? [
        [390, 844],
        [320, 568],
      ]
    : [
        [1440, 900],
        [931, 900],
      ]) {
    await page.setViewportSize({ width, height });
    for (const mode of ["narrow", "medium", "wide"]) {
      await page.click("#reading-toggle");
      await page.click(`[data-mode-width="${mode}"]`);
      await page.keyboard.press("Escape");
      for (const theme of ["dark", "light"]) {
        await choose(page.locator("#theme"), theme);
        for (const status of ["Showing 2 of 4", "显示 2 / 4 篇"]) {
          await expect(bar.getByRole("status")).toHaveText(status);
          await fits(page);
          expect(
            await bar.evaluate((el) => {
              const box = el.getBoundingClientRect();
              return Array.from(el.querySelectorAll("input,button")).every(
                (control) => {
                  if (!control.getClientRects().length) return true;
                  const bounds = control.getBoundingClientRect();
                  return (
                    bounds.left >= box.left - 1 &&
                    bounds.right <= box.right + 1 &&
                    (innerWidth > 930 ||
                      Math.min(bounds.height, bounds.width) >= 44)
                  );
                },
              );
            }),
          ).toBe(true);
          await switchLanguage(page);
        }
      }
    }
  }
});

function treeBranch(tree: Locator, path: string) {
  return tree.locator(
    `.tree-branch:has(> .branch-row > .branch-link[href="${path}"])`,
  );
}

async function expectOptimizationTree(tree: Locator) {
  await expect(tree.locator('.branch-row[data-ancestor="true"] > .branch-link'))
    .toHaveAttribute("href", machineLearning);
  await expect(tree.locator('.branch-link[aria-current="page"]'))
    .toHaveAttribute("href", optimizationPath);
}

test("tree chevrons disclose branches and labels navigate to overviews", async ({
  page,
}) => {
  await page.goto("/");
  const tree = page.locator("#knowledge-sidebar");
  const openTree = async () => {
    if (mobile(page)) await page.click("#sidebar-toggle");
    await expect(tree).toBeVisible();
  };
  await openTree();
  await expect(tree.locator("summary, .overview")).toHaveCount(0);
  await expect(tree.locator(".sort-line .select-trigger")).toHaveCSS(
    "height",
    mobile(page) ? "44px" : "32px",
  );
  const ml = treeBranch(tree, machineLearning);
  await expect(ml.locator(":scope > .branches > [data-post]")).toHaveCount(0);
  await expect(
    ml.locator(":scope > .branches > .tree-branch > .branches > [data-post]"),
  ).toHaveCount(2);
  await expect(
    treeBranch(tree, "/topics/categories/ai-agents/").locator(
      ':scope > .branches > [data-post="reliable-agents"]',
    ),
  ).toHaveCount(1);

  for (const [path, name] of [
    [machineLearning, "Machine Learning"],
    [optimizationPath, "Optimization"],
    [seriesPath, "Neural Optimization"],
  ]) {
    const branch = treeBranch(tree, path);
    const row = branch.locator(":scope > .branch-row");
    const button = row.locator("button.twisty");
    const link = row.locator("a.branch-link");
    const children = branch.locator(":scope > .branches");
    await expect(link.locator(":scope > .branch-name")).toHaveText(name);
    await expect(link).toHaveAccessibleName(name);
    await expect(row.locator("button a, a button")).toHaveCount(0);
    const nested = path === optimizationPath;
    await expect(link.locator(":scope > svg")).toHaveCount(1);
    await expect(link).toHaveCSS("font-weight", nested ? "550" : "600");
    const count = link.locator(":scope > .number");
    await expect(count).toHaveText("2");
    await expect(count).toHaveAttribute("aria-hidden", "true");
    await expect(button).toHaveAccessibleName("Toggle folder " + name);
    await expect(children).toHaveAttribute("id", /.+/);
    await expect(button).toHaveAttribute(
      "aria-controls",
      (await children.getAttribute("id"))!,
    );
    const before = page.url();
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(children).toBeHidden();
    await expect(page).toHaveURL(before);
    await button.press("Enter");
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(children).toBeVisible();
    await expect(page).toHaveURL(before);
    if (path === machineLearning) {
      await count.click();
    } else if (nested) {
      // The final two pixels are link padding beyond the right-aligned count.
      const box = (await link.boundingBox())!;
      await link.click({ position: { x: box.width - 2, y: box.height / 2 } });
    } else {
      await link.locator(":scope > svg").click();
    }
    await expect(page).toHaveURL(path);
    await expect(page.locator("h1")).toHaveText(name);
    await openTree();
    await expect(link).toHaveAttribute("aria-current", "page");
    if (nested) await expectOptimizationTree(tree);
  }
});

test("modified clicks on tree counts keep the original page open", async ({ page }) => {
  await page.goto("/");
  if (mobile(page)) await page.click("#sidebar-toggle");
  const link = page.locator(`#knowledge-sidebar .branch-link[href="${machineLearning}"]`);
  const [opened] = await Promise.all([
    page.context().waitForEvent("page"),
    link.locator(".number").click({ modifiers: ["ControlOrMeta"] }),
  ]);
  await expect(opened).toHaveURL(machineLearning);
  await opened.close();
  await expect(page).toHaveURL("/");
  await link.locator(".branch-name").click();
  await expect(page).toHaveURL(machineLearning);
});

async function observeFirstTree(page: Page) {
  await page.addInitScript(() => {
    function inspect() {
      const sidebar = document.getElementById("knowledge-sidebar");
      if (!sidebar) return requestAnimationFrame(inspect);
      const root = document.documentElement;
      const workspace = document.querySelector(".workspace")!;
      root.dataset.firstTree = [
        root.dataset.sidebar,
        sidebar.offsetWidth,
        root.hasAttribute("data-sidebar-animating") ||
          workspace.getAnimations().length > 0,
      ].join("/");
    }
    requestAnimationFrame(inspect);
  });
}

test("knowledge tree docks with saved state or opens as a modal drawer", async ({
  page,
}) => {
  if (mobile(page)) return checkTreeDrawer(page);
  await observeFirstTree(page);
  await page.goto("/");
  const tree = page.locator("#knowledge-sidebar");
  const toggle = page.locator("#sidebar-toggle");
  await expect(page.locator("html")).toHaveAttribute(
    "data-first-tree",
    "open/268/false",
  );
  await expect(page.locator(".sidebar-shell")).toHaveCSS("position", "sticky");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const folder = treeBranch(tree, machineLearning);
  const twisty = folder.locator(":scope > .branch-row > .twisty");
  const article = folder.locator('[data-post="gradient-descent"]');
  await twisty.click();
  await expect(article).toBeHidden();
  await twisty.click();
  await article.click();
  await expect(page).toHaveURL(gradient);
  await expect(article).toHaveAttribute("aria-current", "page");
  await expect(
    tree.locator('[data-group="series"] [aria-current="page"]'),
  ).toHaveAttribute("href", gradient);
  await expect(page.locator("aside.toc")).toBeVisible();
  await toggle.click();
  await expect(tree).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(
    await page.evaluate(() => localStorage.getItem("sidebar-collapsed")),
  ).toBe("true");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute(
    "data-first-tree",
    "collapsed/0/false",
  );
  await toggle.click();
  await expect(tree).toBeVisible();
  await page.setViewportSize({ width: 931, height: 900 });
  await expect(tree).toBeHidden();
  await expect(page.locator("#sidebar-resize")).toBeHidden();
  await toggle.click();
  await expect(page.locator("#tree-drawer")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator("#tree-drawer")).toBeHidden();
  await expect(page.locator(".sidebar-shell #knowledge-sidebar")).toBeVisible();
  await expect(page.locator("#sidebar-resize")).toBeVisible();
});

test.describe("desktop knowledge sidebar", () => {
  // Exercise both the minimum docked viewport and the standard desktop.
  test.beforeEach(async ({ page }) => {
    if (mobile(page)) await page.setViewportSize({ width: 1280, height: 720 });
  });

  test("only explicit toggles animate and collapsed controls are inert", async ({
    page,
  }) => {
    await page.goto("/");
    const root = page.locator("html");
    const rail = page.locator("#knowledge-sidebar");
    const shell = page.locator(".sidebar-shell");
    for (const reduced of [false, true]) {
      await page.emulateMedia({
        reducedMotion: reduced ? "reduce" : "no-preference",
      });
      for (const collapse of [true, false]) {
        // Sample in the click task so a busy runner cannot miss the transition.
        const motion = await page
          .locator("#sidebar-toggle")
          .evaluate((button) => {
            const grid = document.querySelector(".workspace")!;
            (button as HTMLButtonElement).click();
            const transition = grid
              .getAnimations()
              .find(
                (animation) =>
                  animation instanceof CSSTransition &&
                  animation.transitionProperty === "grid-template-columns",
              );
            return {
              gated: document.documentElement.hasAttribute(
                "data-sidebar-animating",
              ),
              duration: Number(transition?.effect?.getTiming().duration ?? 0),
              width:
                grid.querySelector<HTMLElement>(".sidebar-shell")!.offsetWidth,
            };
          });
        const width = collapse ? 0 : 268;
        if (reduced) {
          expect(motion.duration).toBeLessThan(1);
          expect(motion.width).toBe(width);
        } else {
          expect(motion.gated).toBe(true);
          expect(motion.duration).toBeCloseTo(200);
        }
        await expect(root).not.toHaveAttribute("data-sidebar-animating");
        for (const el of [shell, rail]) {
          await expect
            .poll(() =>
              el.evaluate((node) => node.getBoundingClientRect().width),
            )
            .toBe(width);
          await expect(el).toHaveJSProperty("inert", collapse);
        }
        await expect(rail).toHaveCSS("opacity", collapse ? "0" : "1");
        if (collapse) {
          await expect(page.locator("#sidebar-resize")).toBeHidden();
          await rail.locator("input").focus();
          await expect(rail.locator("input")).not.toBeFocused();
        }
      }
    }
  });

  test("drag clamps, persists before paint and double-click resets", async ({
    page,
  }) => {
    await observeFirstTree(page);
    await page.goto("/");
    const handle = page.locator("#sidebar-resize");
    const root = page.locator("html");
    await expect(handle).toHaveCSS("cursor", "col-resize");
    await expect(handle).toHaveCSS("touch-action", "none");
    const edge = await page
      .locator("#knowledge-sidebar")
      .evaluate(
        (rail) =>
          rail.getBoundingClientRect().left +
          rail.clientLeft +
          rail.clientWidth,
      );
    const box = (await handle.boundingBox())!;
    expect(box.width).toBe(9);
    expect(box.x).toBeGreaterThanOrEqual(edge);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (const [delta, width] of [
      [-120, 220],
      [260, 420],
      [80, 348],
    ]) {
      await page.mouse.move(x + delta, y);
      await expect(root).toHaveAttribute("data-resizing");
      await expect(handle).toHaveAttribute("aria-valuenow", String(width));
      await expect(page.locator("#knowledge-sidebar")).toHaveCSS(
        "width",
        width + "px",
      );
      expect(
        await page
          .locator(".workspace")
          .evaluate((el) => el.getAnimations().length),
      ).toBe(0);
    }
    await page.mouse.up();
    await expect(root).not.toHaveAttribute("data-resizing");
    expect(
      await page.evaluate(() => localStorage.getItem("sidebar-width")),
    ).toBe("348");
    await page.reload();
    await expect(root).toHaveAttribute("data-first-tree", "open/348/false");
    await handle.dblclick();
    await expect(handle).toHaveAttribute("aria-valuenow", "268");
    await page.reload();
    await expect(root).toHaveAttribute("data-first-tree", "open/268/false");
    for (const [stored, width] of [
      ["invalid", 268],
      ["120", 220],
      ["999", 420],
    ]) {
      await page.evaluate(
        (value) => localStorage.setItem("sidebar-width", value),
        String(stored),
      );
      await page.reload();
      await expect(root).toHaveAttribute(
        "data-first-tree",
        `open/${width}/false`,
      );
    }
  });

  test("localized splitter supports keyboard sizing and focus handoff", async ({
    page,
  }) => {
    await page.goto(gradient);
    const handle = page.locator("#sidebar-resize");
    await expect(handle).toHaveRole("separator");
    for (const [attr, value] of Object.entries({
      "aria-orientation": "vertical",
      "aria-controls": "knowledge-sidebar",
      "aria-valuemin": "220",
      "aria-valuemax": "420",
      "aria-valuenow": "268",
      tabindex: "0",
    }))
      await expect(handle).toHaveAttribute(attr, value);
    for (const label of ["Resize knowledge tree", "调整知识目录宽度"]) {
      await expect(handle).toHaveAccessibleName(label);
      await expect(handle).toHaveAttribute("title", label);
      await switchLanguage(page);
    }
    await handle.focus();
    for (const [key, width] of [
      ["ArrowRight", 284],
      ["Shift+ArrowLeft", 236],
      ["ArrowLeft", 220],
      ["End", 420],
      ["Home", 220],
      ["Shift+ArrowRight", 268],
    ] as const) {
      await page.keyboard.press(key);
      await expect(handle).toHaveAttribute("aria-valuenow", String(width));
      await expect(page.locator(".sidebar-shell")).toHaveCSS(
        "width",
        width + "px",
      );
    }
    await page.evaluate(() =>
      window.scrollTo({ top: 1250, behavior: "instant" }),
    );
    await page.keyboard.press("Enter");
    await expect(page.locator("#sidebar-toggle")).toBeFocused();
    await expect(page.locator("#sidebar-toggle")).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".sidebar-shell")).toHaveCSS("width", "0px");
    await page.keyboard.press("Enter");
    await expect(handle).toBeVisible();
    await expect(page.locator(".sidebar-shell")).toHaveCSS("width", "268px");
  });

  test("maximum width fits every reading mode and switches tight contents", async ({
    page,
  }) => {
    test.slow();
    await page.goto("/");
    await page.locator("#sidebar-resize").press("End");
    const rail = page.locator("#knowledge-sidebar");
    for (const route of ["/", "/articles/", gradient]) {
      await page.goto(route);
      for (const mode of ["narrow", "medium", "wide"]) {
        await page.click("#reading-toggle");
        await page.click(`[data-mode-width="${mode}"]`);
        await page.keyboard.press("Escape");
        await expect(page.locator("html")).toHaveAttribute("data-width", mode);
        for (const width of [1280, 1440, 1728]) {
          await page.setViewportSize({ width, height: 900 });
          await expect(rail).toHaveCSS("width", "420px");
          await fits(page);
          expect(
            await rail.evaluate((el) => el.scrollWidth <= el.clientWidth),
            [route, mode, width].join(" "),
          ).toBe(true);
          if (route === gradient && width === 1280) {
            await expect(page.locator("aside.toc")).toBeHidden();
            await expect(page.locator("details.toc")).toBeVisible();
          }
        }
      }
    }
  });

  test("reveals the current link and keeps article contents sticky", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 360 });
    await page.goto(gradient);
    await expect(
      page.locator('#knowledge-sidebar a[aria-current="page"]').first(),
    ).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 1440, height: 900 });
    const toc = page.locator("aside.toc");
    await expect(toc).toBeVisible();
    await expect(toc).toHaveCSS("position", "sticky");
    for (const top of [800, 1400]) {
      await page.evaluate(
        (top) => window.scrollTo({ top, behavior: "instant" }),
        top,
      );
      await expect
        .poll(() =>
          toc.evaluate((el) =>
            Math.abs(
              el.getBoundingClientRect().top -
                parseFloat(getComputedStyle(el).top),
            ),
          ),
        )
        .toBeLessThan(1);
    }
  });
});

test("tree filters and sorts independently of the article list and chapter order", async ({
  page,
}) => {
  await page.goto("/articles/?tags=inference");
  const tree = page.locator("#knowledge-sidebar");
  if (mobile(page)) await page.click("#sidebar-toggle");
  // Compact drawers keep the first tag row only until the reader expands it.
  const moreTags = tree.locator(".tree-tags-more");
  if (await moreTags.isVisible()) await moreTags.click();
  const category = tree.locator('[data-group="categories"]');
  const ml = treeBranch(category, machineLearning);
  const child = treeBranch(category, optimizationPath);
  const counts = ml.locator(".branch-row > .branch-link > .number");
  const chapters = tree.locator('[data-group="series"] [data-post]');
  const input = tree.getByRole("searchbox");
  const sort = tree.locator("#tree-sort");
  await expect(ml.locator("[data-post]")).toHaveText([
    /Training Dynamics/,
    /Gradient Descent/,
  ]);
  await choose(sort, "oldest");
  await expect(ml.locator("[data-post]")).toHaveText([
    /Gradient Descent/,
    /Training Dynamics/,
  ]);
  await choose(sort, "updated");
  await expect(ml.locator("[data-post]")).toHaveText([
    /Training Dynamics/,
    /Gradient Descent/,
  ]);
  await expect(chapters).toHaveText([
    /^1\. Gradient Descent/,
    /^2\. Training Dynamics/,
  ]);
  await child.locator(".twisty").click();
  await ml.locator(":scope > .branch-row > .twisty").click();
  await input.evaluate((el: HTMLInputElement) => {
    el.value = "momentum";
    el.dispatchEvent(
      new InputEvent("input", { bubbles: true, isComposing: true }),
    );
  });
  await expect(category.locator(":scope > .tree-branch:visible")).toHaveCount(
    3,
  );
  await input.dispatchEvent("compositionend");
  await expect(category.locator(":scope > .tree-branch:visible")).toHaveCount(
    1,
  );
  await expect(counts).toHaveText(["1", "1"]);
  await expect(ml.locator('.twisty[aria-expanded="true"]')).toHaveCount(2);
  await expect(ml.locator("[data-post]:visible")).toHaveText([
    /Gradient Descent/,
  ]);
  await input.fill("");
  const optimization = tree.locator('[data-tree-tag="optimization"]');
  await optimization.click();
  await expect(counts).toHaveText(["2", "2"]);
  await tree.locator('[data-tree-tag="python"]').click();
  await expect(counts).toHaveText(["1", "1"]);
  await input.fill("schedule");
  await expect(tree.locator("#tree-empty")).toContainText(
    "No matching articles.",
  );
  await expect(tree.locator(".tree-branch:visible")).toHaveCount(0);
  if (mobile(page)) await page.locator("#tree-close").click();
  await switchLanguage(page);
  if (mobile(page)) await page.locator("#sidebar-toggle").click();
  await expect(tree).toHaveAccessibleName("知识目录");
  await expect(input).toHaveAttribute("placeholder", "筛选目录…");
  await expect(sort).toHaveAttribute("value", "updated");
  await expect(sort).toHaveText("最近更新");
  await expect(optimization).toHaveAttribute("aria-pressed", "true");
  await expect(tree.locator("#tree-empty")).toContainText(
    "没有符合条件的文章。",
  );
  await tree.getByRole("button", { name: "重置", exact: true }).click();
  await expect(
    ml.locator(":scope > .branch-row > .twisty"),
  ).toHaveAccessibleName(
    "展开或收起文件夹 Machine Learning",
  );
  await expect(child.locator(".twisty")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(input).toHaveValue("");
  await expect(sort).toHaveAttribute("value", "updated");
  await expect(category.locator(":scope > .tree-branch:visible")).toHaveCount(
    3,
  );
  await input.fill("tool contracts");
  await expect(category.locator("[data-post]:visible")).toHaveText([
    "Building Reliable AI Agents",
  ]);
  await tree.locator("#tree-clear").click();
  await expect(tree.locator("#tree-clear")).toBeHidden();
  if (mobile(page)) await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/articles\/\?tags=inference$/);
  expect(await articleIds(page)).toEqual(["llm-inference"]);
});

async function checkTreeDrawer(page: Page) {
  await page.goto(gradient);
  const toggle = page.locator("#sidebar-toggle");
  const tree = page.locator("#knowledge-sidebar");
  const close = page.locator("#tree-close");
  await expect(tree).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.click("#menu");
  await toggle.click();
  await expect(page.locator("#nav")).toBeHidden();
  await expect(close).toBeFocused();
  await expect(page.locator("#tree-drawer #knowledge-sidebar")).toBeVisible();
  await expect(page.locator("#sidebar-resize")).toBeHidden();
  await expect(tree.locator(".language")).toHaveCount(0);
  await expect(
    tree.locator('[data-group="categories"] [aria-current="page"]'),
  ).toBeInViewport({ ratio: 1 });
  const tags = tree.locator(".tree-tags");
  // The drawer wraps the tag row instead of scrolling it sideways.
  expect(
    await tags.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth && el.scrollHeight >= el.clientHeight,
    ),
  ).toBe(true);
  await expect(tags.locator(".tree-tags-more")).toBeVisible();
  await tree.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(close).toBeInViewport({ ratio: 1 });
  await tree.evaluate((el) => (el.scrollTop = 0));
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(tree.getByRole("searchbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tree).toBeHidden();
  await expect(page.locator(".sidebar-shell #knowledge-sidebar")).toHaveCount(1);
  await expect(toggle).toBeFocused();
  await page.click("#reading-toggle");
  await toggle.click();
  await expect(page.locator("#reading-panel")).toBeHidden();
  await page.mouse.click(380, 280);
  await expect(toggle).toBeFocused();
  await expect(tree).toBeHidden();
  await toggle.click();
  await close.click();
  await expect(toggle).toBeFocused();
  await expect(tree).toBeHidden();
  await page.reload();
  await expect(tree).toBeHidden();
}

test("knowledge shell fits all reading widths and maintains header targets", async ({
  page,
}) => {
  test.slow();
  const sizes = mobile(page)
    ? [
        [390, 844],
        [320, 568],
      ]
    : [
        [1728, 900],
        [1440, 900],
        [1280, 900],
        [931, 900],
      ];
  await page.goto(gradient);
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    for (const mode of ["narrow", "medium", "wide"]) {
      await page.click("#reading-toggle");
      await page.click(`[data-mode-width="${mode}"]`);
      await page.keyboard.press("Escape");
      for (const theme of ["dark", "light"]) {
        await choose(page.locator("#theme"), theme);
        for (const locale of ["en", "zh-CN"]) {
          await expect(page.locator("html")).toHaveAttribute("lang", locale);
          await fits(page);
          const header = page.locator(".mast .wrap");
          expect(
            await header.evaluate((el) => el.scrollWidth <= el.clientWidth),
            [width, mode, theme, locale].join(" "),
          ).toBe(true);
          expect(
            await header.locator(":scope > :visible").evaluateAll((elements) =>
              elements.every((el) => {
                const box = el.getBoundingClientRect();
                return box.width >= 44 && box.height >= 44;
              }),
            ),
          ).toBe(true);
          if (width < 1280) await page.click("#sidebar-toggle");
          const rail = page.locator("#knowledge-sidebar");
          await expect(rail).toBeVisible();
          await rail.getByRole("searchbox").fill("optimization");
          await expect(rail.locator(".tree-matches")).toBeVisible();
          expect(
            await rail.evaluate((el) => el.scrollWidth <= el.clientWidth),
          ).toBe(true);
          await fits(page);
          if (width < 1280) await page.keyboard.press("Escape");
          await switchLanguage(page);
        }
      }
    }
  }
});

test("control boundaries and badge text meet contrast thresholds", async ({
  page,
}) => {
  await page.goto("/articles/");
  for (const theme of ["light", "dark"]) {
    await choose(page.locator("#theme"), theme);
    const ratios = await page.evaluate(() => {
      const probe = document.createElement("span");
      document.body.append(probe);
      function luminance(token: string) {
        probe.style.color = `var(--${token})`;
        const [r, g, b] = getComputedStyle(probe)
          .color.match(/\d+/g)!
          .map((value) => {
            const c = Number(value) / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      function contrast(a: string, b: string) {
        const pair = [luminance(a), luminance(b)];
        return (Math.max(...pair) + 0.05) / (Math.min(...pair) + 0.05);
      }
      const result = {
        paper: contrast("border-control", "paper"),
        soft: contrast("border-control", "soft"),
        badge: contrast("draft-ink", "draft-bg"),
        rail: contrast("border-control", "surface-sidebar"),
        control: contrast("border-control", "surface-subtle"),
        hover: contrast("border-control", "surface-hover"),
        focusBar: contrast("accent", "surface-elevated"),
        railText: contrast("muted", "surface-sidebar"),
        pillText: contrast("muted", "surface-subtle"),
        selected: contrast("accent", "surface-selected"),
        pressed: contrast("paper", "accent"),
      };
      probe.remove();
      return result;
    });
    expect(ratios.paper, theme).toBeGreaterThanOrEqual(3);
    expect(ratios.soft, theme).toBeGreaterThanOrEqual(3);
    expect(ratios.badge, theme).toBeGreaterThanOrEqual(4.5);
    // The refined workspace surfaces keep the same non-text and text floors.
    expect(ratios.rail, theme).toBeGreaterThanOrEqual(3);
    expect(ratios.control, theme).toBeGreaterThanOrEqual(3);
    expect(ratios.hover, theme).toBeGreaterThanOrEqual(3);
    expect(ratios.focusBar, theme).toBeGreaterThanOrEqual(5);
    expect(ratios.railText, theme).toBeGreaterThanOrEqual(4.5);
    expect(ratios.pillText, theme).toBeGreaterThanOrEqual(4.5);
    expect(ratios.selected, theme).toBeGreaterThanOrEqual(4.5);
    expect(ratios.pressed, theme).toBeGreaterThanOrEqual(4.5);
  }
});

test("the first Tab skips navigation and the document starts with H1", async ({
  page,
}) => {
  for (const path of ["/", gradient]) {
    await page.goto(path);
    const first = page.locator("h1,h2,h3,h4,h5,h6").first();
    expect(await first.evaluate((el) => el.tagName)).toBe("H1");
    const skip = page.locator(".skip-link");
    await expect(skip).not.toBeInViewport();
    await page.keyboard.press("Tab");
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport({ ratio: 1 });
    await expect(skip).toHaveAccessibleName(
      path === "/" ? "Skip to main content" : "跳到正文内容",
    );
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(path + "#main-content");
    await expect(page.locator("main#main-content")).toBeFocused();
    if (path === "/") await switchLanguage(page);
  }
});

test("motion preferences govern controls, anchor scrolling and overlays", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/articles/");
  const overlays = [
    ["#reading-toggle", "#reading-panel", 280],
    ["#theme", ".select-panel:popover-open", 140],
    ["#open", "#site-search", 280],
    ...(mobile(page)
      ? [["#sidebar-toggle", "#tree-drawer", 280] as const]
      : []),
  ] as const;
  const chevron = page.locator("#knowledge-sidebar .twisty svg").first();
  await expect(chevron).toHaveCSS("transition-property", "transform");

  for (const reduced of [false, true]) {
    if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
    const root = page.locator("html");
    await expect(root).toHaveCSS(
      "scroll-behavior",
      reduced ? "auto" : "smooth",
    );
    const durations = await root.evaluate((el) => {
      const css = getComputedStyle(el);
      return ["--dur-fast", "--dur-base"].map((token) => {
        const value = css.getPropertyValue(token).trim();
        return parseFloat(value) * (value.endsWith("ms") ? 1 : 1000);
      });
    });
    expect(durations).toEqual(reduced ? [0, 0] : [140, 200]);

    for (const control of [
      page.locator("#open"),
      page.locator(".pills button").first(),
    ]) {
      const seconds = await control.evaluate((el) =>
        parseFloat(getComputedStyle(el).transitionDuration),
      );
      expect(seconds).toBeCloseTo(reduced ? 0 : 0.14, 4);
    }
    const rotation = await chevron.evaluate((el) =>
      parseFloat(getComputedStyle(el).transitionDuration),
    );
    expect(rotation).toBeCloseTo(reduced ? 0 : 0.16, 4);

    for (const [trigger, selector, duration] of overlays) {
      await page.click(trigger);
      const panel = page.locator(selector);
      await expect(panel).toBeVisible();
      await expect(panel).not.toHaveCSS("animation-name", "none");
      const { seconds, easing, supportsSpring } = await panel.evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          seconds: parseFloat(style.animationDuration),
          easing: style.animationTimingFunction,
          supportsSpring: CSS.supports("animation-timing-function", "linear(0, 1)"),
        };
      });
      expect(seconds).toBeCloseTo(reduced ? 0 : duration / 1000, 4);
      if (selector.startsWith(".select-panel")) {
        expect(easing).toBe("cubic-bezier(0.22, 1, 0.36, 1)");
      } else if (!reduced && supportsSpring) {
        expect(easing).toMatch(/^linear\(/);
        expect(easing).toContain("1.031");
      } else {
        expect(easing).toBe("cubic-bezier(0.22, 0.8, 0.2, 1)");
      }
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await expect(page.locator(trigger)).toBeFocused();
    }
  }
});

test("breadcrumbs and footer localize without changing authored names", async ({
  page,
}) => {
  const title = "Gradient Descent, Learning Rates, and Momentum";
  for (const [path, en, zh] of [
    [
      gradient,
      ["Articles", "Machine Learning", "Optimization", title],
      ["文章", "Machine Learning", "Optimization", title],
    ],
    [
      "/topics/categories/machine-learning/",
      ["Topics", "Categories", "Machine Learning"],
      ["主题", "分类", "Machine Learning"],
    ],
    [
      optimizationPath,
      ["Topics", "Categories", "Machine Learning", "Optimization"],
      ["主题", "分类", "Machine Learning", "Optimization"],
    ],
    [
      "/topics/tags/python/",
      ["Topics", "Tags", "Python"],
      ["主题", "标签", "Python"],
    ],
    [
      "/series/neural-optimization/",
      ["Series", "Neural Optimization"],
      ["系列", "Neural Optimization"],
    ],
  ] as const) {
    await page.goto(path);
    const trail = page.locator(".breadcrumb[data-pagefind-ignore]");
    await expect(
      trail.locator('li:last-child > span[aria-current="page"]'),
    ).toHaveText(await page.locator("h1").innerText());
    const segments = trail.locator("li > a, li > [aria-current]");
    await expect(segments).toHaveText([...en]);
    await switchLanguage(page);
    await expect(trail).toHaveAccessibleName("面包屑导航");
    await expect(segments).toHaveText([...zh]);
    await expect(page.locator("footer nav a")).toHaveText([
      "文章",
      "主题",
      "系列",
      "归档",
      "关于",
      "RSS",
    ]);
    await switchLanguage(page);
    await expect(segments).toHaveText([...en]);
  }
});

test("section links copy the full URL and offer a localized fallback", async ({
  page,
}) => {
  await page.goto(gradient);
  const anchor = page.locator(
    "#experiment .heading-anchor[data-pagefind-ignore]",
  );
  await page.evaluate(() => history.replaceState({ position: 42 }, ""));
  await anchor.click();
  expect(await page.evaluate(() => history.state)).toEqual({ position: 42 });
  await expect(page).toHaveURL(gradient + "#experiment");
  await expect(anchor).toHaveAccessibleName("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    page.url(),
  );
  await switchLanguage(page);
  await expect(anchor).toHaveAccessibleName("已复制");
  await expect(anchor).toHaveAccessibleName("复制章节链接");
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("Denied"));
  });
  const first = page.locator(".prose h2 .heading-anchor").first();
  await first.click();
  await expect(first).toHaveAccessibleName("请手动复制地址栏中的链接");
  await expect(page).toHaveURL(gradient + "#the-update-rule");
});

test("article progress and global return to top respect both motion modes", async ({
  page,
}) => {
  const progress = page.locator("#reading-progress");
  const back = page.locator("#back-to-top");
  // Compact layouts keep the control in the footer instead of over the column.
  const control = mobile(page) ? page.locator("#back-to-top-footer") : back;
  for (const motion of ["no-preference", "reduce"] as const) {
    await page.emulateMedia({ reducedMotion: motion });
    await page.goto(gradient);
    await expect(progress).toHaveAttribute("aria-valuenow", "0");
    await expect(back).toBeHidden();
    await page.evaluate(() =>
      window.scrollTo({ top: 700, behavior: "instant" }),
    );
    await expect(control).toBeVisible();
    await expect(progress).toHaveAttribute("aria-valuenow", /^[1-9]\d?$/);
    await fits(page);
    await page.evaluate(() =>
      window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
    );
    await expect(progress).toHaveAttribute("aria-valuenow", "100");
    if (!mobile(page)) {
      // The float settles on the next frame, so compare the settled layout.
      await expect
        .poll(async () => {
          const links = await page.locator("footer nav").boundingBox();
          const button = await back.boundingBox();
          return !!links && !!button && links.x + links.width < button.x;
        })
        .toBe(true);
    }
    await control.click();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await expect(progress).toHaveAttribute("aria-valuenow", "0");
    await expect(back).toBeHidden();
  }
  await page.goto("/articles/");
  await expect(progress).toHaveCount(0);
  await switchLanguage(page);
  await page.evaluate(() => window.scrollTo(0, 500));
  await expect(control).toBeVisible();
  await expect(control).toHaveAccessibleName("返回顶部");
});

base("related posts rank only eligible matches and explain the exact score", () => {
  const post = (id: string, category: string, tags: string[], date = 1, draft = false) =>
    ({ id, data: { category, tags, publishedAt: new Date(date), draft } }) as Post;
  const current = post("current", "AI", ["Agents", "LLMs"]);
  const category = post("topic", "AI", ["Planning"], 10);
  const tag = post("tag", "Systems", ["Inference", "LLMs"]);
  const both = post("both", "AI", ["LLMs", "Agents", "Training"]);
  const unrelated = post("none", "News", ["Events"], 20);
  const posts = [
    unrelated, current, category, tag, both,
    post("prev", "AI", current.data.tags),
    post("next", "AI", current.data.tags),
    post("draft", "AI", current.data.tags, 30, true),
  ];
  const exclude = new Set(["prev", "next"]);
  expect(relatedPostsWithReasons(current, posts, 10, exclude)).toEqual([
    { post: both, score: 5, sharedTags: ["LLMs", "Agents"], sameCategory: true },
    { post: tag, score: 2, sharedTags: ["LLMs"], sameCategory: false },
    { post: category, score: 1, sharedTags: [], sameCategory: true },
  ]);
  expect(relatedPosts(current, posts, 2, exclude)).toEqual([both, tag]);
  expect(relatedPosts(current, [current, unrelated])).toEqual([]);
});

test("continue reading only offers the article sharing the LLMs tag", async ({
  page,
}) => {
  const agents = "/articles/reliable-agents/";
  const inference = "/articles/llm-inference/";
  for (const [path, match] of [
    [agents, inference],
    [inference, agents],
  ]) {
    await page.goto(path);
    const section = page.locator(".related[data-pagefind-ignore]");
    await expect(section.locator("h2")).toHaveText("Continue reading");
    await expect(
      section.getByRole("link", { name: "← All articles" }),
    ).toHaveAttribute("href", "/articles/");
    const links = section.locator(":scope > a");
    await expect(links).toHaveCount(1);
    await expect(links).toHaveAttribute("href", match);
    const reason = links.locator(":scope > .related-reason");
    await expect(reason).toHaveText("Shared tag · LLMs");
    await expect(reason.locator('[lang="en"]')).toHaveText("LLMs");
    await switchLanguage(page);
    await expect(section.locator("h2")).toHaveText("延伸阅读");
    await expect(reason).toHaveText("共同标签 · LLMs");
    await expect(links).toContainText("分钟阅读");
    await switchLanguage(page);
  }
});

test("print keeps the article and removes screen controls in either theme", async ({
  page,
}) => {
  await page.goto(gradient);
  await page.locator(".simulator").scrollIntoViewIfNeeded();
  await expect(
    page.locator(mobile(page) ? "#back-to-top-footer" : "#back-to-top"),
  ).toBeVisible();
  await expect(page.locator(".codebar")).toBeVisible();
  const objective = page.locator(".simulator .select-trigger");
  await expect(page.locator("astro-island[ssr]")).toHaveCount(0);
  const panel = await selectPanel(objective);
  for (const theme of ["dark", "light"]) {
    await page.emulateMedia({ media: "screen" });
    await choose(page.locator("#theme"), theme);
    await objective.click();
    await expect(panel).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(panel).toBeHidden();
    await expect(objective).toBeHidden();
    for (const selector of [
      ".mast",
      "#knowledge-sidebar",
      "#sidebar-resize",
      "#tree-drawer",
      "#site-search",
      "#reading-panel",
      "footer",
      ".skip-link",
      ".breadcrumb",
      "aside.toc",
      "details.toc",
      "#reading-progress",
      "#back-to-top",
      "#back-to-top-footer",
      ".codebar",
      ".heading-anchor",
      ".chapters",
      ".simulator .controls",
      ".simulator .actions",
    ]) {
      await expect(page.locator(selector).first()).toHaveCSS("display", "none");
    }
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      "rgb(255, 255, 255)",
    );
    await expect(page.locator(".workspace")).toHaveCSS("display", "block");
    await expect(page.locator(".reader")).toHaveCSS("display", "block");
    await expect(page.locator(".reader h1")).toBeVisible();
    await expect(page.locator(".prose")).toBeVisible();
    await expect(page.locator(".astro-code span").first()).toHaveCSS(
      "color",
      "rgb(0, 0, 0)",
    );
    await expect(
      page.locator('.simulator svg[role="img"]').first(),
    ).toBeVisible();
    await fits(page);
  }
  await page.goto("/articles/reliable-agents/");
  for (const theme of ["dark", "light"]) {
    await page.emulateMedia({ media: "screen" });
    await choose(page.locator("#theme"), theme);
    await expect(page.locator("section.related")).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(page.locator("section.related")).toHaveCSS("display", "none");
  }
});

test("production reports a Pagefind failure without searching the catalog", async ({
  page,
}) => {
  await page.route("**/pagefind/pagefind.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: 'export function search() { throw new Error("Index unavailable"); }',
    }),
  );
  await page.goto("/");
  await page.locator("#open").click();
  const dialog = page.locator("#site-search");
  await dialog.getByRole("searchbox").fill("Gradient Descent");
  await expect(dialog.getByRole("status")).toHaveText(
    "Search is unavailable. Please try again later.",
  );
  await expect(dialog.getByRole("option")).toHaveCount(0);
});

test("development search uses the local catalog including draft metadata", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/pagefind/"))
      requests.push(request.url());
  });
  await page.goto("http://127.0.0.1:4438/");
  await page.locator("#open").click();
  const dialog = page.locator("#site-search");
  const input = dialog.getByRole("searchbox");
  const hits = dialog.locator('#results a[data-kind="article"]');
  await input.fill("Proposalverification");
  await expect(dialog.getByRole("option")).toHaveCount(2);
  await expect(dialog.locator('a[data-kind="tag"]')).toHaveAttribute(
    "href", "/topics/tags/proposalverification/",
  );
  await expect(hits).toHaveCount(1);
  await expect(hits).toHaveAttribute("href", "/articles/speculative-decoding/");
  await expect(hits.locator(".result-category")).toHaveText("Inference Experiments");
  await expect(hits.locator(".excerpt")).toContainText("draft model");
  await expect(hits.locator(".excerpt *")).toHaveCount(0);
  await input.fill("Neural Optimization");
  await expect(dialog.getByRole("option")).toHaveCount(3);
  await expect(dialog.locator('a[data-kind="series"]')).toHaveAttribute("href", seriesPath);
  await expect(hits).toHaveCount(2);
  await expect(hits.locator("strong")).toHaveText([
    "Training Dynamics and Learning Rate Schedules",
    "Gradient Descent, Learning Rates, and Momentum",
  ]);
  await expect(hits.locator(".result-category")).toHaveText([
    "Machine Learning / Optimization",
    "Machine Learning / Optimization",
  ]);
  await input.fill("deduplication");
  await expect(dialog.getByRole("status")).toHaveText("No results");
  expect(requests).toEqual([]);
});

test("command search navigates hits with the keyboard", async ({ page }) => {
  await page.goto("/");
  const trigger = page.locator("#open");
  const dialog = page.locator("#site-search");
  const input = dialog.getByRole("searchbox");
  const results = page.locator("#results");
  const hits = results.getByRole("option");
  const active = page.locator('#results [aria-selected="true"]');

  await trigger.click();
  await expect(input).toBeFocused();
  await expect(results).toHaveAttribute("role", "listbox");
  await input.fill("momentum");
  await expect(page.getByRole("status")).toHaveText("2 found");
  await expect(hits).toHaveCount(2);
  await expect(active).toHaveCount(1);
  await expect(hits.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(input).toHaveAttribute("aria-activedescendant", "search-hit-0");

  await page.keyboard.press("ArrowDown");
  await expect(hits.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(hits.nth(0)).toHaveAttribute("aria-selected", "false");
  await expect(input).toHaveAttribute("aria-activedescendant", "search-hit-1");

  await page.keyboard.press("ArrowUp");
  await expect(hits.nth(0)).toHaveAttribute("aria-selected", "true");

  await page.keyboard.press("End");
  await expect(hits.last()).toHaveAttribute("aria-selected", "true");
  await expect(input).toHaveAttribute("aria-activedescendant", "search-hit-1");

  await page.keyboard.press("Home");
  await expect(hits.first()).toHaveAttribute("aria-selected", "true");
  await expect(active).toHaveCount(1);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await input.fill("momentum");
  await expect(hits).toHaveCount(2);
  await page.keyboard.press("ArrowDown");
  const href = await hits.nth(1).getAttribute("href");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(href!.replace(/\//g, "\\/") + "$"));
});

test("command search shows compact metadata, text-only excerpts and localized chrome", async ({
  page,
}) => {
  await page.goto("/");
  const dialog = page.locator("#site-search");
  const input = dialog.getByRole("searchbox");
  await page.locator("#open").click();
  await input.fill("momentum");
  const first = page.locator("#results a").first();
  await expect(first.locator(".result-category")).toHaveText(
    /Machine Learning/,
  );
  await expect(first.locator("[data-minutes]")).toHaveText(/^\d+ min read$/);
  const excerpt = first.locator(".excerpt");
  await expect(excerpt).not.toBeEmpty();
  await expect(excerpt.locator("*")).toHaveCount(0);
  await expect(dialog.locator(".search-hints kbd")).toHaveText([
    "↑↓",
    "↵",
    "Esc",
  ]);
  await expect(dialog.locator(".search-hints")).toContainText("Navigate");
  await expect(page.getByRole("status")).toHaveText("2 found");

  await switchDialogLanguage(page);
  await expect(page.getByRole("status")).toHaveText("找到 2 条结果");
  await expect(dialog.locator(".search-hints")).toContainText("切换");
  await expect(first.locator("[data-minutes]")).toHaveText(/分钟阅读$/);
  await expect(first.locator(".result-category")).toHaveText(
    /Machine Learning/,
  );
});

test("tree search lists matching taxonomy beside the filtered tree", async ({
  page,
}) => {
  await page.goto("/articles/");
  const tree = page.locator("#knowledge-sidebar");
  const drawer = mobile(page);
  if (drawer) await page.click("#sidebar-toggle");
  const input = tree.getByRole("searchbox");
  const matches = tree.locator(".tree-matches");
  const summary = tree.locator("#tree-summary");
  const shown = matches.locator(".tree-match:not([hidden])");

  await expect(matches).toBeHidden();
  await expect(summary).toHaveText("");
  await expect(summary).toHaveAttribute("aria-live", "polite");

  await input.fill("optimization");
  await expect(matches).toBeVisible();
  expect(
    await shown.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-match-kind")),
    ),
  ).toEqual(["subcategory", "series", "tag"]);
  await expect(summary).toHaveText("2 articles · 3 direct matches");
  await expect(shown.first().locator(".match-kind")).toHaveText("Subcategory");
  await expect(shown.first()).toHaveAttribute(
    "href",
    "/topics/categories/machine-learning/optimization/",
  );
  expect(
    await tree.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await fits(page);

  if (drawer) await page.locator("#tree-close").click();
  await switchLanguage(page);
  if (drawer) await page.click("#sidebar-toggle");
  await expect(summary).toHaveText("2 篇文章 · 3 个直接匹配项");
  await expect(shown.first().locator(".match-kind")).toHaveText("子分类");
  expect(
    await tree.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);

  await shown.first().click();
  await expect(page).toHaveURL(
    "/topics/categories/machine-learning/optimization/",
  );
});

test("direct matches toggle tags and count the filtered articles", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("sidebar-width", "220");
    localStorage.setItem("theme", "dark");
  });
  await page.goto("/");
  const tree = page.locator("#knowledge-sidebar");
  if (mobile(page)) await page.click("#sidebar-toggle");
  const input = tree.getByRole("searchbox");
  const panel = tree.locator(".tree-matches");
  const counts = panel.locator(".tree-match:visible .match-count");
  const articles = tree.locator('[data-group="categories"] [data-post]:visible');
  const python = panel.locator('button[data-match-tag="python"]');
  const pill = tree.locator('[data-tree-tag="python"]');

  await input.fill("python");
  await expect(counts).toHaveText(["1"]);
  await python.click();
  await expect(page).toHaveURL("/");
  await expect(input).toHaveValue("python");
  await expect(python).toHaveAttribute("aria-pressed", "true");
  await expect(pill).toBeVisible();
  await expect(pill).toHaveAttribute("aria-pressed", "true");
  await input.fill("optimization");
  await expect(counts).toHaveText(["1", "1", "1"]);
  await expect(articles).toHaveText([/Gradient Descent/]);
  await pill.click();
  await expect(counts).toHaveText(["2", "2", "2"]);
  await expect(articles).toHaveCount(2);
  expect(await tree.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  await input.fill("python");
  await python.click();
  await python.click();
  await expect(python).toHaveAttribute("aria-pressed", "false");
  await expect(pill).toHaveAttribute("aria-pressed", "false");
  await input.fill("cosine");
  await expect(panel).toBeVisible();
  await expect(articles).toHaveText([/Training Dynamics/]);
  await expect(counts).toHaveCount(0);
  await tree.locator("#tree-clear").click();
  await expect(panel).toBeHidden();
  await expect(articles).toHaveCount(4);

  await input.fill("machine learning");
  await expect(counts).toHaveText(["2"]);
  await panel.locator('[data-match-kind="category"]:visible').click();
  await expect(page).toHaveURL(machineLearning);
});

test("tree search hides the match list when the query is cleared", async ({
  page,
}) => {
  await page.goto("/");
  const tree = page.locator("#knowledge-sidebar");
  if (mobile(page)) await page.click("#sidebar-toggle");
  const input = tree.getByRole("searchbox");
  const matches = tree.locator(".tree-matches");
  const summary = tree.locator("#tree-summary");

  await input.fill("neural");
  await expect(matches).toBeVisible();
  await expect(
    matches.locator('.tree-match:not([hidden])[data-match-kind="series"]'),
  ).toHaveCount(1);
  await expect(summary).toContainText("direct matches");

  await input.fill("");
  await expect(matches).toBeHidden();
  await expect(summary).toHaveText("");
  await expect(tree.locator("#tree-clear")).toBeHidden();

  await input.fill("neural");
  await matches.locator('[data-match-kind="series"]:visible').click();
  await expect(page).toHaveURL(seriesPath);
});

test("article polish keeps the interface face, borderless theme and 44px targets", async ({
  page,
}) => {
  await page.goto(gradient);
  await page.locator(".simulator").scrollIntoViewIfNeeded();
  await expect(page.locator("astro-island[ssr]")).toHaveCount(0);
  const family = await page
    .locator(".simulator .select-trigger")
    .evaluate((el) => getComputedStyle(el).fontFamily);
  expect(family).toContain("Inter Variable");
  expect(family).not.toContain("Source Serif");

  const theme = page.locator("#theme");
  expect(
    await theme.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        width: style.borderTopWidth,
        style: style.borderTopStyle,
        background: style.backgroundColor,
      };
    }),
  ).toEqual({
    width: "0px",
    style: "none",
    background: "rgba(0, 0, 0, 0)",
  });
  await theme.hover();
  await expect
    .poll(() =>
      theme.evaluate((el) => getComputedStyle(el).backgroundColor),
    )
    .not.toBe("rgba(0, 0, 0, 0)");
  await page.mouse.move(2, 2);

  const anchor = page.locator(".prose .heading-anchor").first();
  await anchor.evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  const target = await anchor.evaluate((el) => {
    const before = getComputedStyle(el, "::before");
    const rect = el.getBoundingClientRect();
    const inset = parseFloat(before.top);
    return {
      position: before.position,
      width: rect.width - 2 * inset,
      height: rect.height - 2 * inset,
      hit:
        document.elementFromPoint(rect.right + 4, rect.top + rect.height / 2) ===
        el,
    };
  });
  expect(target.position).toBe("absolute");
  expect(target.width).toBeGreaterThanOrEqual(44);
  expect(target.height).toBeGreaterThanOrEqual(44);
  expect(target.hit).toBe(true);
  expect(await anchor.evaluate((el) => el.textContent)).toBe("#");
});

test("both contents copies mark the active heading with aria-current", async ({
  page,
}) => {
  for (const [width, visible, hidden] of [
    [1440, "aside.toc", "details.toc"],
    [390, "details.toc", "aside.toc"],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(gradient);
    await expect(page.locator(visible)).toBeVisible();
    await expect(page.locator(hidden)).toBeHidden();
    const heading = page.locator(".prose h2[id]").nth(1);
    const id = await heading.getAttribute("id");
    await heading.evaluate((el) =>
      el.scrollIntoView({ block: "start", behavior: "instant" }),
    );
    for (const copy of ["aside.toc", "details.toc"]) {
      await expect(
        page.locator(`${copy} a[aria-current="location"]`),
      ).toHaveCount(1);
      await expect(page.locator(`${copy} a[href="#${id}"]`)).toHaveAttribute(
        "aria-current",
        "location",
      );
      await expect(
        page.locator(`${copy} a[aria-current="page"]`),
      ).toHaveCount(0);
    }
  }
});

test("compact navigation follows the keyboard and never exposes covered links", async ({
  page,
}) => {
  const compact = [[390, 844], [900, 1024]] as const;
  for (const [width, height] of compact) {
    await page.setViewportSize({ width, height });
    for (const chinese of [false, true]) {
      const where = `${width}x${height} ${chinese ? "zh" : "en"}`;
      await page.goto(gradient);
      // The locale persists across routes, so align it with this pass.
      if (
        (await page.evaluate(() => document.documentElement.lang) === "zh-CN") !==
        chinese
      )
        await switchLanguage(page);
      const menu = page.locator("#menu");
      const nav = page.locator("#nav");
      const labels = chinese
        ? ["首页", "文章", "主题", "系列", "归档", "关于"]
        : ["Home", "Articles", "Topics", "Series", "Archive", "About"];
      await expect(nav).toBeHidden();
      await expect(menu).toHaveAttribute("aria-expanded", "false");

      // Opening from the keyboard keeps focus on the trigger, so the next stop
      // is the first link of the panel instead of the page underneath it.
      await menu.focus();
      await page.keyboard.press("Enter");
      await expect(menu).toHaveAttribute("aria-expanded", "true");
      await expect(nav).toBeVisible();
      for (const label of labels) {
        await page.keyboard.press("Tab");
        expect(
          await page.evaluate(() => {
            const active = document.activeElement;
            if (!active?.closest("#nav")) return null;
            return active.textContent?.trim();
          }),
          where,
        ).toBe(label);
        expect(
          await page.evaluate(() => !!document.activeElement?.closest("main")),
          where,
        ).toBe(false);
      }

      // Leaving the menu group collapses the panel before anything covered by
      // it can take focus.
      await page.keyboard.press("Tab");
      await expect(page.locator("#open")).toBeFocused();
      await expect(nav).toBeHidden();
      await expect(menu).toHaveAttribute("aria-expanded", "false");

      // Escape closes the panel and returns focus to the trigger.
      await menu.focus();
      await page.keyboard.press("Enter");
      await expect(nav).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(nav).toBeHidden();
      await expect(menu).toHaveAttribute("aria-expanded", "false");
      await expect(menu).toBeFocused();

      // A click outside the group collapses it too.
      await page.keyboard.press("Enter");
      await expect(nav).toBeVisible();
      await page.mouse.click(width - 6, height - 6);
      await expect(nav).toBeHidden();
      await expect(menu).toHaveAttribute("aria-expanded", "false");
    }
  }
});

test("compact navigation dismisses sibling panels and resets across the breakpoint", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(gradient);
  const menu = page.locator("#menu");
  const nav = page.locator("#nav");
  const reading = page.locator("#reading-panel");
  const themes = await selectPanel(page.locator("#theme"));

  await page.click("#reading-toggle");
  await expect(reading).toBeVisible();
  await menu.click();
  await expect(nav).toBeVisible();
  await expect(reading).toBeHidden();
  await expect(page.locator("#reading-toggle")).toHaveAttribute(
    "aria-expanded",
    "false",
  );

  await page.locator("#theme").click();
  await expect(themes).toBeVisible();
  await menu.click();
  await expect(nav).toBeVisible();
  await expect(themes).toBeHidden();

  // Crossing the breakpoint resets the compact disclosure state.
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(nav).toBeVisible();
  await expect(menu).toBeHidden();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(nav).not.toHaveClass(/expanded/);

  // Wide layouts keep their own order: the hidden trigger never takes a stop.
  await page.locator(".brand").focus();
  await page.keyboard.press("Tab");
  await expect(nav.locator("a").first()).toBeFocused();
});

test("return to top never covers the code copy control", async ({ page }) => {
  for (const [width, height] of [
    [390, 844],
    [900, 1024],
    [1440, 900],
  ] as const) {
    const where = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    await page.goto(gradient);
    const copy = page.locator(".codebar button").first();
    for (const offset of [8, 20, 32, 44, 56]) {
      const scan = await copy.evaluate(async (el, offset) => {
        const target =
          el.getBoundingClientRect().top + scrollY - (innerHeight - offset);
        window.scrollTo({ top: target, behavior: "instant" });
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        const box = el.getBoundingClientRect();
        const covered: string[] = [];
        const top = Math.max(0, Math.ceil(box.top));
        const bottom = Math.min(innerHeight - 2, Math.floor(box.bottom) - 1);
        for (let y = top; y <= bottom; y += 1) {
          for (let x = Math.ceil(box.left); x <= Math.floor(box.right) - 1; x += 1) {
            const hit = document.elementFromPoint(x + 0.5, y + 0.5);
            if (hit !== el && !el.contains(hit))
              covered.push(`${x},${y} ${hit?.id || hit?.tagName || "none"}`);
          }
        }
        return { covered, top: Math.round(box.top), scrollY: Math.round(scrollY) };
      }, offset);
      expect(scan.covered, `${where} at ${offset}px`).toEqual([]);
      expect(scan.top, `${where} at ${offset}px`).toBeGreaterThan(
        height - 60 - 1,
      );
    }

    // The lowest position still copies and never jumps the reader to the top.
    await copy.evaluate((el) =>
      el.scrollIntoView({ block: "end", behavior: "instant" }),
    );
    const before = await page.evaluate(() => Math.round(scrollY));
    expect(before).toBeGreaterThan(320);
    await copy.click();
    await expect(copy).toHaveText("Copied");
    expect(await page.evaluate(() => Math.round(scrollY))).toBe(before);

    // The control itself stays reachable with a full touch target.
    const control = page.locator(
      width < 1280 ? "#back-to-top-footer" : "#back-to-top",
    );
    await expect(control).toBeVisible();
    if (width < 1280) await expect(page.locator("#back-to-top")).toBeHidden();
    const box = (await control.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await control.click();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  }
});

test("inline contents stay the hit target above the math that follows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 1024 });
  await page.goto(gradient);
  const summary = page.locator("details.toc summary");
  await expect(summary).toBeVisible();
  const scan = await summary.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const blocked: string[] = [];
    const probe = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y);
      if (!hit || !(hit === el || el.contains(hit)))
        blocked.push(
          `${x.toFixed(1)},${y.toFixed(1)} ${hit?.className?.toString() || hit?.tagName || "none"}`,
        );
    };
    for (let y = box.top; y < box.bottom; y += 0.5)
      for (let x = box.left; x < box.right; x += 1) probe(x + 0.5, y + 0.25);
    probe(box.left + box.width / 2, box.top + box.height / 2);
    const prose = document.querySelector(".prose")!;
    const style = getComputedStyle(prose);
    const toc = getComputedStyle(el.parentElement!);
    return {
      blocked,
      prose: {
        position: style.position,
        isolation: style.isolation,
        zIndex: style.zIndex,
        overflow: style.overflow,
      },
      toc: { position: toc.position, zIndex: toc.zIndex },
    };
  });
  expect(scan.blocked).toEqual([]);
  expect(scan.prose).toEqual({
    position: "relative",
    isolation: "isolate",
    zIndex: "0",
    overflow: "visible",
  });
  expect(scan.toc).toEqual({ position: "relative", zIndex: "1" });

  const box = (await summary.boundingBox())!;
  for (const open of [true, false, true, false]) {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator("details.toc")).toHaveJSProperty("open", open);
  }

  // The isolation must not clip or disable the math underneath.
  const math = await page.evaluate(() => {
    const display = document.querySelector<HTMLElement>(
      ".prose .katex-display",
    )!;
    const range = document.createRange();
    range.selectNodeContents(display.querySelector(".katex")!);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    return {
      selected: selection.toString().trim().length,
      overflowX: getComputedStyle(display).overflowX,
      clipped: display.scrollHeight > display.clientHeight,
    };
  });
  expect(math.selected).toBeGreaterThan(0);
  expect(math.overflowX).toBe("auto");
  expect(math.clipped).toBe(false);
});

test("compact explorer keeps the first screen for articles", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/articles/");
  const bar = page.locator("#article-filters");
  const disclosure = bar.locator(".facet-disclosure");
  await expect(disclosure.locator("> summary")).toContainText("Filters");
  await expect(disclosure).toHaveJSProperty("open", false);
  await expect(bar.locator(".badge")).toBeHidden();
  await expect(bar.locator(".active-chips")).toBeHidden();
  await expect(bar.getByRole("searchbox")).toBeVisible();
  await expect(bar.locator("#article-sort")).toBeVisible();
  const visible = await page
    .locator(".article-list h2 a")
    .evaluateAll((links) =>
      links.filter((link) => link.getBoundingClientRect().bottom <= 844).length,
    );
  expect(visible).toBeGreaterThanOrEqual(2);
  await fits(page);

  // The overview keeps the destination link and drops the redundant facet.
  await page.goto(machineLearning);
  await expect(
    page.locator(`#subcategories a[href="${optimizationPath}"]`),
  ).toBeVisible();
  await expect(page.locator(".article-filters [data-subcategory]")).toHaveCount(
    0,
  );
  await expect(page.locator(".article-filters [data-tag]")).toHaveCount(3);
});

test("facet disclosure reports active filters and survives a reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/articles/?category=machine-learning&tags=python");
  const bar = page.locator("#article-filters");
  const disclosure = bar.locator(".facet-disclosure");
  const chips = bar.locator(".active-chips .chip");
  const expectActive = async () => {
    await expect(disclosure).toHaveJSProperty("open", true);
    await expect(disclosure.locator("> summary")).toContainText("Filters");
    await expect(disclosure.locator(".badge")).toHaveText("2");
    await expect(chips).toHaveText(["Machine Learning×", "#Python×"]);
    await expect(bar.locator(".clear-filters")).toBeEnabled();
  };
  await expectActive();
  await page.reload();
  await expectActive();

  // Collapsing keeps the active filters readable and removable.
  await disclosure.locator("> summary").click();
  await expect(disclosure).toHaveJSProperty("open", false);
  await expect(chips).toHaveCount(2);
  await expect(bar.locator(".clear-filters")).toBeVisible();
  await chips.first().click();
  await expect(chips).toHaveText(["#Python×"]);
  await expect(page).toHaveURL(/\?tags=python$/);
});

test("article header starts the body above the fold on compact screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const chinese of [false, true]) {
    await page.goto(gradient);
    if (
      (await page.evaluate(() => document.documentElement.lang) === "zh-CN") !==
      chinese
    )
      await switchLanguage(page);
    expect(
      await page.locator(".prose").evaluate((el) => el.getBoundingClientRect().top),
      chinese ? "zh" : "en",
    ).toBeLessThan(550);
    for (const href of [
      "/articles/",
      machineLearning,
      optimizationPath,
      seriesPath,
    ]) {
      await expect(
        page.locator(`article a[href="${href}"]`).first(),
      ).toBeVisible();
    }
    // The breadcrumb owns the taxonomy and the series link appears once.
    await expect(
      page.locator("[data-pagefind-body] .meta .category-path"),
    ).toHaveCount(0);
    await expect(page.locator(`.links a[href="${seriesPath}"]`)).toHaveCount(1);
    await expect(page.locator(`.breadcrumb a[href="${seriesPath}"]`)).toHaveCount(
      0,
    );
    await expect(
      page.locator('.breadcrumb [aria-current="page"]'),
    ).toHaveAttribute("aria-current", "page");
  }
  // List cards keep their taxonomy.
  await page.goto("/articles/");
  await expect(
    page.locator("#article-list .meta .category-path").first(),
  ).toBeVisible();
});

test("drawer tags wrap, expand in place and keep the selection visible", async ({
  page,
}) => {
  for (const [width, height] of [
    [390, 844],
    [900, 1024],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(gradient);
    await page.click("#sidebar-toggle");
    const box = page.locator("#knowledge-sidebar .tree-tags");
    const more = box.locator(".tree-tags-more");
    await expect(box).toBeVisible();
    const metrics = await box.evaluate((el) => {
      const right = el.getBoundingClientRect().right;
      const pills = Array.from(
        el.querySelectorAll<HTMLElement>("[data-tree-tag]"),
      );
      return {
        overflow: el.scrollWidth > el.clientWidth,
        cut: pills.filter(
          (pill) =>
            !pill.hidden && pill.getBoundingClientRect().right > right + 1,
        ).length,
        hidden: pills.filter((pill) => pill.hidden).length,
        total: pills.length,
      };
    });
    expect(metrics.overflow).toBe(false);
    expect(metrics.cut).toBe(0);
    expect(metrics.hidden).toBeGreaterThan(0);
    expect(metrics.total).toBe(7);
    await expect(more).toBeVisible();
    await expect(more).toHaveAttribute("aria-expanded", "false");
    const collapsedLabel = (await more.innerText()).trim();
    expect(collapsedLabel).toMatch(/^\+\d+$/);
    await expect(more).toHaveAccessibleName(
      `Show ${collapsedLabel.slice(1)} more tags`,
    );
    expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    await more.click();
    await expect(box.locator("[data-tree-tag]:visible")).toHaveCount(7);
    await expect(more).toHaveAttribute("aria-expanded", "true");
    expect((await more.innerText()).trim()).toBe("Show fewer");
    await expect(more).not.toHaveAttribute("aria-label");
    await expect(more).toHaveAccessibleName("Show fewer");

    // A tag outside the collapsed row stays visible once it is selected.
    const last = box.locator('[data-tree-tag="tool-use"]');
    await last.click();
    await more.click();
    await expect(last).toBeVisible();
    await expect(last).toHaveAttribute("aria-pressed", "true");
    await expect(more).toHaveAttribute("aria-expanded", "false");
  }
});

test("chapter navigation and continue reading never repeat an article", async ({
  page,
}) => {
  for (const path of [gradient, training]) {
    await page.goto(path);
    const chapters = await page
      .locator(".chapters a")
      .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
    expect(chapters).toEqual([path === gradient ? training : gradient]);
    await expect(page.locator("section.related")).toHaveCount(0);
  }
});

test("knowledge tree marks the ancestor path to the current page", async ({
  page,
}) => {
  await page.goto(gradient);
  if (mobile(page)) await page.click("#sidebar-toggle");
  const rows = page.locator(
    '#knowledge-sidebar .branch-row[data-ancestor="true"]',
  );
  await expect(rows).toHaveCount(3);
  await expect(rows.locator(".branch-name")).toHaveText([
    "Machine Learning",
    "Optimization",
    "Neural Optimization",
  ]);
  await expect(
    page.locator(
      '#knowledge-sidebar [data-group="series"] [data-post="gradient-descent"]',
    ),
  ).toHaveAttribute("aria-current", "page");
  const [ancestor, other] = await page.evaluate(() => [
    getComputedStyle(
      document.querySelector('.branch-row[data-ancestor="true"] + .branches')!,
      "::before",
    ).backgroundColor,
    getComputedStyle(
      document.querySelector('.branch-row:not([data-ancestor]) + .branches')!,
      "::before",
    ).backgroundColor,
  ]);
  expect(other).toBe("rgba(0, 0, 0, 0)");
  expect(ancestor).not.toBe(other);

  await page.goto("/articles/reliable-agents/");
  if (mobile(page)) await page.click("#sidebar-toggle");
  await expect(
    page.locator('#knowledge-sidebar .branch-row[data-ancestor="true"] .branch-name'),
  ).toHaveText(["AI Agents"]);
});

test("header focus order follows the visual order", async ({ page }) => {
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(gradient);
    const seen: { id: string; x: number }[] = [];
    await page.locator("#sidebar-toggle").focus();
    for (let step = 0; step < 16; step++) {
      const stop = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || !el.closest(".mast")) return null;
        return {
          id: el.id || el.className || el.tagName,
          x: Math.round(el.getBoundingClientRect().left),
        };
      });
      if (!stop) break;
      seen.push(stop);
      await page.keyboard.press("Tab");
    }
    expect(seen.length, `${width}px stops`).toBeGreaterThan(4);
    for (let i = 1; i < seen.length; i++)
      expect(
        seen[i].x,
        `${width}px ${seen[i - 1].id} -> ${seen[i].id}`,
      ).toBeGreaterThanOrEqual(seen[i - 1].x);
    await fits(page);
  }
});

test("the footer reserves the corner only while the float is active", async ({
  page,
}) => {
  for (const [width, height, floating] of [
    [390, 844, false],
    [900, 1024, false],
    [1440, 900, true],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(gradient);
    await page.evaluate(() =>
      window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
    );
    await expect
      .poll(
        () =>
          page.evaluate(() => ({
            floating: document.documentElement.dataset.floatingTop,
            padding: parseFloat(
              getComputedStyle(
                document.querySelector("footer")!,
              ).paddingInlineEnd,
            ),
            back: !document.querySelector<HTMLElement>("#back-to-top")!.hidden,
            inFlow: !document.querySelector<HTMLElement>(
              "#back-to-top-footer",
            )!.hidden,
          })),
        `${width}px`,
      )
      .toEqual({
        floating: String(floating),
        padding: floating ? 16 : 0,
        back: floating,
        inFlow: !floating,
      });
  }

  // A classic scrollbar narrows the layout box, so the float must not reach
  // into content that still sits in the corner.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(gradient);
  await page.addStyleTag({
    content:
      "html{scrollbar-width:auto}::-webkit-scrollbar{width:15px}::-webkit-scrollbar-thumb{background:#ccc}",
  });
  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  await page.waitForTimeout(150);
  const overlap = await page.evaluate(() => {
    const back = document.querySelector<HTMLElement>("#back-to-top")!;
    if (back.hidden) return false;
    const button = back.getBoundingClientRect();
    return [...document.querySelectorAll("footer a, footer button")].some(
      (el) => {
        const box = el.getBoundingClientRect();
        return box.right > button.left && box.left < button.right;
      },
    );
  });
  expect(overlap).toBe(false);
});

test("compact math, code and tables stay readable without panning", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(gradient);
  const metrics = await page.evaluate(() => {
    const pre = document.querySelector<HTMLElement>(".prose pre")!;
    const displays = Array.from(
      document.querySelectorAll<HTMLElement>(".prose .katex-display"),
    );
    const wrap = document.querySelector<HTMLElement>(".prose .table-wrap")!;
    const cell = wrap.querySelector<HTMLElement>("th")!;
    return {
      code: pre.scrollWidth - pre.clientWidth,
      longest: Math.max(...pre.innerText.split("\n").map((line) => line.length)),
      displays: displays.map((el) => el.scrollWidth - el.clientWidth),
      rows: displays[1].querySelectorAll(
        ".mtable > .col-align-r > .vlist-t > .vlist-r",
      ).length,
      heights: displays.map((el) => el.getBoundingClientRect().height),
      table: wrap.querySelector("table")!.offsetWidth - wrap.clientWidth,
      columns: wrap.querySelectorAll("thead th").length,
      cell: {
        minWidth: getComputedStyle(cell).minWidth,
        padding: getComputedStyle(cell).paddingLeft,
      },
    };
  });
  expect(metrics.code).toBe(0);
  expect(metrics.longest).toBeLessThanOrEqual(32);
  expect(metrics.displays).toEqual([0, 0]);
  expect(metrics.rows).toBe(2);
  expect(metrics.heights[1]).toBeGreaterThan(metrics.heights[0]);
  expect(metrics.table).toBe(0);
  expect(metrics.columns).toBe(3);
  expect(metrics.cell.minWidth).toBe("84px");
  expect(metrics.cell.padding).toBe("8.8px");
  await fits(page);
});

test("wide blocks signal the content beyond their edge", async ({ page }) => {
  await page.goto(gradient);
  for (const selector of [
    ".prose .table-wrap",
    ".prose .katex-display",
    ".prose pre",
  ]) {
    const cue = await page.locator(selector).first().evaluate((el) => {
      const css = getComputedStyle(el);
      return {
        attachment: css.backgroundAttachment,
        layers: css.backgroundImage.split("linear-gradient").length - 1,
      };
    });
    expect(cue.attachment, selector).toBe("local, local, scroll, scroll");
    expect(cue.layers, selector).toBe(4);
  }
  const wrap = page.locator(".prose .table-wrap").first();
  await wrap.evaluate((el) => {
    (el.querySelector("table") as HTMLElement).style.minWidth = "1200px";
  });
  expect(
    await wrap.evaluate((el) => el.scrollWidth > el.clientWidth),
  ).toBe(true);
  await page.emulateMedia({ media: "print" });
  await expect(wrap).toHaveCSS("background-image", "none");
  await expect(page.locator(".prose pre").first()).toHaveCSS(
    "background-image",
    "none",
  );
});

test("search excerpts highlight matches without markup or title repeats", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#open").click();
  const input = page.locator("#site-search input");
  await input.fill("gradient");
  const hits = page.locator("#results a");
  await expect(hits).toHaveCount(2);
  const shape = await hits.locator(".excerpt").evaluateAll((excerpts) => {
    const ranges = Array.from(CSS.highlights.get("search-match") ?? []);
    return excerpts.map((excerpt) => {
      const matches = ranges.filter((range) => excerpt.contains(range.startContainer));
      const clamp = excerpt.getBoundingClientRect();
      const box = (matches[0] as Range)?.getBoundingClientRect();
      return {
        text: excerpt.textContent!,
        children: excerpt.childElementCount,
        matches: matches.map(String),
        visible: box && box.top >= clamp.top - 1 && box.bottom <= clamp.bottom + 1,
      };
    });
  });
  const titles = await hits.locator("strong").allInnerTexts();
  expect(shape).toHaveLength(2);
  for (const [index, hit] of shape.entries()) {
    expect(hit.children, titles[index]).toBe(0);
    expect(hit.matches.join(" ").toLowerCase()).toContain("gradient");
    expect(hit.text.startsWith(titles[index])).toBe(false);
    expect(hit.visible).toBe(true);
  }

  // Keyboard navigation still opens a hit.
  await page.keyboard.press("ArrowDown");
  const href = await hits.nth(1).getAttribute("href");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(href!.replace(/\//g, "\\/") + "$"));

  for (const theme of ["light", "dark"]) {
    await page.goto("/");
    await choose(page.locator("#theme"), theme);
    await page.locator("#open").click();
    await page.locator("#site-search input").fill("gradient");
    await expect(hits).toHaveCount(2);
    const ratio = await page
      .locator("#results .excerpt")
      .first()
      .evaluate((el) => {
        const luminance = (value: string) => {
          const [r, g, b] = value
            .match(/\d+/g)!
            .map((part) => Number(part) / 255)
            .map((c) =>
              c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
            );
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const css = getComputedStyle(el, "::highlight(search-match)");
        const pair = [luminance(css.color), luminance(css.backgroundColor)];
        return (Math.max(...pair) + 0.05) / (Math.min(...pair) + 0.05);
      });
    expect(ratio, theme).toBeGreaterThanOrEqual(4.5);
  }
});

test("chart tooltips carry units and trimmed values", async ({ page }) => {
  const sweep = async (count: number) => {
    const chart = page.locator(".chart");
    await chart.scrollIntoViewIfNeeded();
    await expect(chart.locator("canvas")).toBeVisible();
    const box = (await chart.boundingBox())!;
    const seen = new Set<string>();
    for (let i = 0; i < count; i++) {
      await page.mouse.move(
        box.x + 46 + ((box.width - 70) / count) * (i + 0.5),
        box.y + box.height / 2,
      );
      await expect(page.locator(".chart-tooltip")).toBeVisible();
      seen.add((await page.locator(".chart-tooltip").innerText()).trim());
    }
    return seen;
  };

  await page.goto("/articles/training-dynamics/");
  const rates = await sweep(11);
  expect(rates.has("Update 30 · 79.4% of peak")).toBe(true);
  expect(rates.has("Update 50 · 50% of peak")).toBe(true);
  expect([...rates].every((text) => /^Update \d+ · [\d.]+% of peak$/.test(text)))
    .toBe(true);
  await expect(page.locator(".chart")).toHaveAttribute(
    "aria-label",
    /Learning rate as a fraction of its peak: Update 0 · 100% of peak/,
  );

  await page.goto("/articles/llm-inference/");
  const memory = await sweep(9);
  expect([...memory].every((text) => text.endsWith("GiB"))).toBe(true);
  expect(memory.has("8k · 1 GiB")).toBe(true);
  await expect(page.locator(".chart")).toHaveAttribute(
    "aria-label",
    /Dense KV memory: 0 · 0 GiB/,
  );
});

test.describe("sticky workspace shell and ClientRouter", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("pins masthead and sidebar with independent wheel scrolling", async ({
    page,
  }) => {
    await page.goto(gradient);
    const mast = page.locator(".mast");
    const shell = page.locator(".sidebar-shell");
    const rail = page.locator("#knowledge-sidebar");
    await expect(mast).toHaveCSS("position", "sticky");
    const mastBox = (await mast.boundingBox())!;
    expect(Math.round(mastBox.y)).toBe(0);
    expect(Math.round(mastBox.height)).toBe(76);
    const shellBox = (await shell.boundingBox())!;
    expect(Math.round(shellBox.y)).toBe(76);
    expect(Math.round(shellBox.height)).toBe(824);
    const railRect = (await rail.boundingBox())!;
    expect(Math.round(railRect.y + railRect.height)).toBeLessThanOrEqual(900);

    // Wheel over the rail (including near the bottom of the viewport) scrolls
    // only #knowledge-sidebar and keeps window.scrollY at 0.
    await page.evaluate(() => {
      const box = document.createElement("div");
      box.id = "synthetic-overflow";
      for (let i = 0; i < 25; i++) {
        const item = document.createElement("p");
        item.textContent = "Synthetic overflow row " + i;
        item.style.cssText = "height:48px;margin:0";
        box.append(item);
      }
      document.getElementById("knowledge-sidebar")!.append(box);
    });
    await page.mouse.move(railRect.x + railRect.width / 2, 870);
    await page.mouse.wheel(0, 450);
    await expect.poll(() => rail.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    // Real wheel input over <main> scrolls the window while chrome stays pinned.
    const mainBox = (await page.locator("#main-content").boundingBox())!;
    await page.mouse.move(mainBox.x + mainBox.width / 2, 400);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 250);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
    expect(Math.abs((await mast.boundingBox())!.y)).toBeLessThan(1);
    expect(Math.abs((await shell.boundingBox())!.y - 76)).toBeLessThan(1);
  });

  test("ClientRouter keeps workspace chrome and state across navigations", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    await page.goto("/");
    await page.evaluate(() => {
      (window as any).__persistedSidebar =
        document.getElementById("knowledge-sidebar");
      (window as any).__persistedMast = document.querySelector(".mast");
      (window as any).__persistedDrawer =
        document.getElementById("tree-drawer");
      (window as any).__persistedSearch =
        document.getElementById("site-search");
    });
    const isPersisted = () =>
      page.evaluate(() => {
        const w = window as any;
        return (
          w.__persistedSidebar ===
            document.getElementById("knowledge-sidebar") &&
          w.__persistedMast === document.querySelector(".mast") &&
          w.__persistedDrawer === document.getElementById("tree-drawer") &&
          w.__persistedSearch === document.getElementById("site-search")
        );
      });
    const expectPersisted = async () => {
      expect(await isPersisted()).toBe(true);
      // Never a hard reload, and never more than one Document navigation.
      expect(
        await page.evaluate(
          () => performance.getEntriesByType("navigation").length,
        ),
      ).toBe(1);
    };

    // Establish sidebar scroll and resized width to verify they survive swaps.
    // Resize first: a wider rail reflows long titles, so the scroll baseline
    // has to be taken at the width the swap will keep.
    await page.locator("#sidebar-resize").focus();
    await page.keyboard.press("ArrowRight");
    expect(
      await page.evaluate(() =>
        getComputedStyle(document.documentElement)
          .getPropertyValue("--sidebar-width")
          .trim(),
      ),
    ).toBe("284px");
    const railScroll = await page.evaluate(() => {
      const rail = document.getElementById("knowledge-sidebar")!;
      // Compact rows fit the home viewport; bound the rail briefly to test
      // that a nonzero internal scroll offset survives workspace swaps.
      rail.style.maxHeight = "280px";
      rail.scrollTop = Math.min(140, rail.scrollHeight - rail.clientHeight);
      return rail.scrollTop;
    });
    expect(railScroll).toBeGreaterThan(0);

    // Home -> Articles via masthead nav.
    await page.locator('#nav a[href="/articles/"]').click();
    await expect(page).toHaveURL(/\/articles\/$/);
    await expect(page.locator("main h1")).toBeVisible();
    await expectPersisted();
    expect(
      await page.evaluate(
        () => document.getElementById("knowledge-sidebar")!.scrollTop,
      ),
    ).toBe(railScroll);
    await page.evaluate(() => {
      document.getElementById("knowledge-sidebar")!.style.maxHeight = "";
    });
    await expect(page.locator('#nav a[href="/articles/"]')).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.locator('#nav a[href="/"]')).not.toHaveAttribute(
      "aria-current",
    );

    // Dark mode and Chinese interface locale must persist without flashing.
    await choose(page.locator("#theme"), "dark");
    await switchLanguage(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("html")).toHaveAttribute("data-lang", "zh");
    await expect(page.locator("#tree-title")).toHaveText("知识目录");
    await expect(page).toHaveTitle("文章 · Sevenzane Journal");

    // Articles -> Gradient Descent via the persisted knowledge sidebar.
    await page
      .locator('#knowledge-sidebar a[data-post="gradient-descent"]')
      .first()
      .click();
    await expect(page).toHaveURL(gradient);
    await expect(page.locator("h1")).toContainText("Gradient Descent");
    await expectPersisted();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("html")).toHaveAttribute("data-lang", "zh");
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
    expect(
      await page.evaluate(() =>
        getComputedStyle(document.documentElement)
          .getPropertyValue("--sidebar-width")
          .trim(),
      ),
    ).toBe("284px");
    expect(await page.title()).toBe(
      "Gradient Descent, Learning Rates, and Momentum · Sevenzane Journal",
    );
    const currentLinks = page.locator(
      '#knowledge-sidebar a[data-post="gradient-descent"][aria-current="page"]',
    );
    expect(await currentLinks.count()).toBeGreaterThanOrEqual(2);
    await expect(
      page.locator(
        '#knowledge-sidebar .branch-row[data-ancestor="true"] > .branch-link > .branch-name',
      ),
    ).toHaveText([
      "Machine Learning",
      "Optimization",
      "Neural Optimization",
    ]);

    // GradientDescentSimulator hydrates and responds after client-side swap.
    const sim = page.locator(".simulator");
    await sim.scrollIntoViewIfNeeded();
    await expect(page.locator("astro-island[ssr]")).toHaveCount(0);
    await expect(sim.locator("dd").first()).toHaveText("0");
    await sim.locator(".actions button").first().click();
    await expect(sim.locator("dd").nth(0)).toHaveText("1");
    await expect(sim.locator("dd").nth(1)).toHaveText("1.6");

    // Top nav back to Articles in Chinese: newly swapped <main> is localized
    // and ArticleExplorer + its SelectMenu bind cleanly.
    await page.locator('#nav a[href="/articles/"]').click();
    await expect(page).toHaveURL(/\/articles\/$/);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page).toHaveTitle("文章 · Sevenzane Journal");
    await expect(page.locator("#article-filters input")).toHaveAttribute(
      "placeholder",
      "筛选文章…",
    );
    await expect(
      page.locator('#knowledge-sidebar a[aria-current="page"]'),
    ).toHaveCount(0);
    await expect(
      page.locator('#knowledge-sidebar .branch-row[data-ancestor="true"]'),
    ).toHaveCount(0);
    await choose(page.locator("#article-sort"), "oldest");
    await expect(page.locator("#article-sort")).toHaveAttribute(
      "value",
      "oldest",
    );

    // Browser Back returns to Gradient Descent with state intact.
    await page.goBack();
    await expect(page).toHaveURL(gradient);
    await expect(page.locator(".simulator")).toBeVisible();
    await expectPersisted();

    // Command palette result click performs a smooth partial swap too.
    await page.locator("#open").click();
    await expect(page.locator("#site-search")).toBeVisible();
    await page.locator("#site-search input").fill("prefill");
    await expect(page.locator("#results a").first()).toBeVisible();
    const currentPath = new URL(page.url()).pathname;
    const hitLinks = page.locator("#results a");
    let targetIndex = 0;
    for (let i = 0; i < (await hitLinks.count()); i++) {
      const path = new URL(
        (await hitLinks.nth(i).getAttribute("href"))!,
        page.url(),
      ).pathname;
      if (path !== currentPath && path !== training) {
        targetIndex = i;
        break;
      }
    }
    const targetHref = new URL(
      (await hitLinks.nth(targetIndex).getAttribute("href"))!,
      page.url(),
    ).pathname;
    await hitLinks.nth(targetIndex).click();
    await expect(page).toHaveURL(new RegExp(targetHref.replace(/\//g, "\\/") + "$"));
    await expect(page.locator("#site-search")).toBeHidden();
    await expectPersisted();

    // Sidebar click to Training Dynamics: Mermaid and Chart hydrate and work.
    await page
      .locator('#knowledge-sidebar a[data-post="training-dynamics"]')
      .first()
      .click();
    await expect(page).toHaveURL(training);
    await expect(page.locator("h1")).toContainText("Training Dynamics");
    await expectPersisted();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("html")).toHaveAttribute("data-lang", "zh");
    await expect(
      page.locator(
        '#knowledge-sidebar a[data-post="training-dynamics"][aria-current="page"]',
      ).first(),
    ).toBeAttached();
    await page.locator(".mermaid-view").scrollIntoViewIfNeeded();
    await expect(page.locator(".mermaid-view svg").first()).toBeVisible();
    const chart = page.locator(".chart");
    await chart.evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await expect(chart.locator("canvas")).toBeVisible();
    await expect(chart).toHaveAttribute("aria-busy", "false");
    const chartBox = (await chart.boundingBox())!;
    const tooltip = page.locator(".chart-tooltip");
    let tooltipText = "";
    for (let i = 0; i < 11 && !tooltipText; i++) {
      await page.mouse.move(
        chartBox.x + 46 + ((chartBox.width - 70) / 11) * (i + 0.5),
        chartBox.y + chartBox.height / 2,
        { steps: 3 },
      );
      for (let attempt = 0; attempt < 10; attempt++) {
        if (await tooltip.isVisible()) {
          tooltipText = (await tooltip.innerText()).trim();
          if (tooltipText) break;
        }
        await page.waitForTimeout(50);
      }
    }
    expect(tooltipText).toMatch(/Update \d+ · [\d.]+% of peak/);

    // Persisted chrome and sidebar controls must not accumulate handlers.
    await page.locator("#reading-toggle").click();
    await expect(page.locator("#reading-panel")).toBeVisible();
    await page.locator("#reading-toggle").click();
    await expect(page.locator("#reading-panel")).toBeHidden();
    const twisty = page
      .locator("#knowledge-sidebar .twisty")
      .first();
    const wasExpanded = (await twisty.getAttribute("aria-expanded")) === "true";
    await twisty.click();
    await expect(twisty).toHaveAttribute(
      "aria-expanded",
      String(!wasExpanded),
    );
    await twisty.click();
    await expect(twisty).toHaveAttribute(
      "aria-expanded",
      String(wasExpanded),
    );

    // Switching back to English restores English title and placeholders.
    await switchLanguage(page);
    await expect(page.locator("html")).toHaveAttribute("data-lang", "en");
    expect(await page.title()).toContain("Training Dynamics");

    expect(consoleErrors).toEqual([]);
  });
});

test("each page declares its own layout tier", async ({ page }) => {
  for (const [path, layout] of [
    ["/", "home"],
    [gradient, "reader"],
    ["/articles/", "collection"],
    [machineLearning, "collection"],
    ["/topics/", "collection"],
    [seriesPath, "collection"],
    ["/archive/", "collection"],
    ["/about/", "collection"],
  ] as const) {
    await page.goto(path);
    await expect(page.locator("main.wrap")).toHaveAttribute("data-layout", layout);
    await fits(page);
  }
});

test("reading width never moves the navigation links", async ({ page }) => {
  test.skip(mobile(page), "the compact header collapses the link row");
  await page.goto(gradient);
  await page.evaluate(() => document.fonts.ready);
  await page.click("#reading-toggle");
  const nav = () =>
    page
      .locator("#nav a")
      .evaluateAll((links) =>
        links.map((link) => Math.round(link.getBoundingClientRect().left)),
      );
  const baseline = await nav();
  const mast = await page
    .locator(".mast .wrap")
    .evaluate((el) => Math.round(el.clientWidth));
  const columns: number[] = [];
  for (const width of ["narrow", "medium", "wide"]) {
    await page.click(`[data-mode-width="${width}"]`);
    await expect(page.locator("html")).toHaveAttribute("data-width", width);
    const next = await nav();
    expect(next, width).toHaveLength(baseline.length);
    next.forEach((x, i) =>
      expect(Math.abs(x - baseline[i]), `${width} link ${i}`).toBeLessThanOrEqual(
        1,
      ),
    );
    expect(
      await page.locator(".mast .wrap").evaluate((el) => Math.round(el.clientWidth)),
      width,
    ).toBe(mast);
    columns.push(
      await page.locator("main.wrap").evaluate((el) => Math.round(el.clientWidth)),
    );
  }
  // The header is decoupled, not the reader: the column still follows the mode.
  expect(columns[0]).toBeLessThan(columns[1]);
  expect(columns[1]).toBeLessThan(columns[2]);
  await page.keyboard.press("Escape");
  await expect(page.locator("#reading-panel")).toBeHidden();
});

test("search trigger is a wide field with a right-aligned keycap", async ({
  page,
}) => {
  await page.goto("/");
  const open = page.locator("#open");
  const box = (await open.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  if (mobile(page)) {
    expect(box.width).toBeLessThanOrEqual(48);
    await expect(open.locator("kbd")).toBeHidden();
    await expect(open.locator("span")).toBeHidden();
    await expect(open.locator("svg")).toBeVisible();
    return;
  }
  expect(box.width).toBeGreaterThanOrEqual(170);
  const kbd = open.locator("kbd");
  await expect(kbd).toBeVisible();
  await expect(kbd).toHaveText("⌘ K");
  const key = (await kbd.boundingBox())!;
  // The keycap hugs the right edge while the icon leads on the left.
  expect(box.x + box.width - (key.x + key.width)).toBeLessThanOrEqual(12);
  expect(key.x - box.x).toBeGreaterThan(box.width * 0.55);
  const icon = (await open.locator("svg").boundingBox())!;
  expect(icon.x - box.x).toBeLessThanOrEqual(20);
  const style = await kbd.evaluate((el) => {
    const css = getComputedStyle(el);
    return {
      background: css.backgroundColor,
      border: css.borderTopWidth,
      radius: parseFloat(css.borderTopLeftRadius),
      marginLeft: css.marginLeft,
    };
  });
  expect(style.border).toBe("1px");
  expect(style.radius).toBeGreaterThan(0);
  expect(style.background).not.toBe("rgba(0, 0, 0, 0)");
  expect(style.marginLeft).not.toBe("0px");
  const fill = await page.evaluate(() => {
    const probe = document.createElement("span");
    document.body.append(probe);
    probe.style.color = "var(--surface-subtle)";
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  });
  await expect(open).toHaveCSS("background-color", fill);
  // Hover promotes the resting whisper border to the control border.
  const resting = await open.evaluate((el) => getComputedStyle(el).borderTopColor);
  await open.hover();
  await expect
    .poll(() => open.evaluate((el) => getComputedStyle(el).borderTopColor))
    .not.toBe(resting);
  await page.mouse.move(2, 2);
  await fits(page);
});

test("knowledge rail keeps its own surface, doc icons and never overflows", async ({
  page,
}) => {
  test.slow();
  await page.goto(gradient);
  const tree = page.locator("#knowledge-sidebar");
  const open = async () => {
    if (mobile(page)) await page.click("#sidebar-toggle");
    await expect(tree).toBeVisible();
  };
  for (const theme of ["light", "dark"]) {
    await choose(page.locator("#theme"), theme);
    for (const locale of ["en", "zh-CN"]) {
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await open();
      const colors = await page.evaluate(() => {
        const probe = document.createElement("span");
        document.body.append(probe);
        const token = (name: string) => {
          probe.style.color = `var(--${name})`;
          return getComputedStyle(probe).color;
        };
        const result = {
          sidebar: token("surface-sidebar"),
          subtle: token("surface-subtle"),
          paper: token("paper"),
        };
        probe.remove();
        return result;
      });
      const where = [theme, locale].join(" ");
      await expect(tree, where).toHaveCSS("background-color", colors.sidebar);
      expect(colors.sidebar, where).not.toBe(colors.paper);
      await expect(
        page.locator(".tree-head"),
        where,
      ).toHaveCSS("background-color", colors.sidebar);
      // Article leaves carry the doc glyph; every folder keeps a folder glyph.
      const leaves = tree.locator("a[data-post]");
      expect(await leaves.count(), where).toBeGreaterThan(0);
      expect(
        await tree.locator("a[data-post] svg").count(),
        where,
      ).toBe(await leaves.count());
      await expect(tree.locator("a[data-post] svg").first()).toBeVisible();
      await expect(
        tree.locator(
          `.branch-link[href="${machineLearning}"] svg`,
        ),
      ).toHaveCount(1);
      await expect(
        tree.locator(`.branch-link[href="${optimizationPath}"] svg`),
      ).toHaveCount(1);
      // Resting pills and controls stay quiet: soft fill, no gray box.
      const pill = tree.locator("[data-tree-tag]").first();
      await expect(pill, where).toHaveCSS("background-color", colors.subtle);
      await expect(pill, where).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
      await expect(
        tree.getByRole("searchbox"),
        where,
      ).toHaveCSS("background-color", colors.subtle);
      expect(
        await tree.evaluate((rail) => rail.scrollWidth <= rail.clientWidth),
        where,
      ).toBe(true);
      await fits(page);
      if (mobile(page)) await page.keyboard.press("Escape");
      await switchLanguage(page);
    }
  }
});

test.describe("Wave 3 command palette, soft filters and reading width", () => {
  test("command palette clear, Esc pill and content focus handoff", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const dialog = page.locator("#site-search");
    const input = dialog.getByRole("searchbox");
    const clear = dialog.locator(".search-clear");
    const closePill = dialog.locator(".close");

    await page.locator("#open").click();
    await expect(dialog).toBeVisible();
    await expect(input).toBeFocused();
    const box = (await dialog.boundingBox())!;
    expect(Math.round(box.width)).toBe(620);
    await expect(dialog).toHaveCSS("border-radius", "16px");
    await expect(dialog).toHaveCSS("overflow", "hidden");
    await expect(input).toHaveCSS("outline-style", "none");
    await expect(input).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(clear).toBeHidden();
    await expect(closePill).toBeVisible();
    await expect(closePill).toHaveAccessibleName("Close with Esc");
    await expect(closePill).toContainText("Esc");
    const footer = dialog.locator(".search-footer");
    await expect(footer).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(footer).toHaveCSS("border-top-width", "1px");
    await expect(footer).toHaveCSS("border-top-style", "solid");
    await expect(footer.locator(".language")).toBeVisible();

    await input.fill("momentum");
    await expect(clear).toBeVisible();
    await expect(dialog.locator(".active")).toHaveCount(1);
    const shape = await dialog.locator(".excerpt").evaluateAll((nodes) =>
      nodes.map((el) => ({
        children: el.childElementCount,
        nodes: el.childNodes.length,
      })),
    );
    for (const item of shape) {
      expect(item.children).toBe(0);
      expect(item.nodes).toBe(1);
    }
    expect(
      await page.evaluate(() => CSS.highlights?.has("search-match")),
    ).toBe(true);

    await clear.click();
    await expect(input).toHaveValue("");
    await expect(input).toBeFocused();
    await expect(clear).toBeHidden();

    // Ordinary dismiss restores focus to the search trigger.
    await input.fill("momentum");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.locator("#open")).toBeFocused();

    // Clicking a result moves focus into the opened article, not the header.
    await page.locator("#open").click();
    await input.fill("momentum");
    await expect(dialog.locator("#results a")).toHaveCount(2);
    const firstHref = await dialog.locator("#results a").first().getAttribute("href");
    await dialog.locator("#results a").first().click();
    await expect(page).toHaveURL(new RegExp(firstHref!.replace(/\//g, "\\/") + "$"));
    await expect(dialog).toBeHidden();
    await expect(page.locator("#main-content")).toBeFocused();

    // Keyboard Enter activation also lands focus on #main-content.
    await page.goto("/");
    await page.locator("#open").click();
    await input.fill("momentum");
    await expect(dialog.locator("#results a")).toHaveCount(2);
    await page.keyboard.press("Enter");
    await expect(page).not.toHaveURL(/127\.0\.0\.1:4437\/$/);
    await expect(dialog).toBeHidden();
    await expect(page.locator("#main-content")).toBeFocused();
  });

  test("mobile drawer navigation focuses #main-content", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.locator("#sidebar-toggle").click();
    const drawer = page.locator("#tree-drawer");
    await expect(drawer).toBeVisible();
    await drawer.locator('a[data-post="gradient-descent"]').first().click();
    await expect(page).toHaveURL(gradient);
    await expect(drawer).toBeHidden();
    await expect(page.locator("#main-content")).toBeFocused();
  });

  test("soft-surface explorer pills filter, sort and stay within bounds", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/articles/");
    const bar = page.locator("#article-filters");
    await expect(bar.locator("input")).toHaveCSS(
      "border-radius",
      "8px",
    );
    const tagPill = bar.locator("[data-tag]").first();
    await tagPill.click();
    await expect(tagPill).toHaveAttribute("aria-pressed", "true");
    await expect(tagPill).toHaveCSS("font-weight", "550");
    const selectedBg = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.background = "var(--surface-selected)";
      document.body.append(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    });
    await expect.poll(() => tagPill.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(selectedBg);
    await fits(page);
  });

  test("four reading presets and continuous width slider sync and persist", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(gradient);
    // Collapse the dock so all four measures fit at their exact pixel widths.
    await page.locator("#sidebar-toggle").click();
    await page.evaluate(() => document.fonts.ready);
    await page.click("#reading-toggle");

    const articleWidth = () =>
      page.locator(".reader article").evaluate((el) =>
        Math.round(el.getBoundingClientRect().width),
      );
    const navLeft = () =>
      page
        .locator("#nav a")
        .evaluateAll((links) =>
          links.map((link) => Math.round(link.getBoundingClientRect().left)),
        );
    const baselineNav = await navLeft();
    const slider = page.locator("#readerMeasure");
    await expect(page.locator("[data-mode-width]")).toHaveCount(4);
    await expect(page.locator(".segments button")).toHaveText([
      "Narrow",
      "Medium",
      "Wide",
      "Full",
    ]);
    await expect(slider).toHaveValue("740");

    for (const [preset, width] of [
      ["narrow", 620],
      ["medium", 740],
      ["wide", 900],
      ["full", 1080],
    ] as const) {
      await page.click(`[data-mode-width="${preset}"]`);
      await expect(page.locator("html")).toHaveAttribute("data-width", preset);
      await expect(slider).toHaveValue(String(width));
      await expect
        .poll(articleWidth)
        .toBe(width);
      await expect(page.locator(".measure-value")).toHaveText(width + "px");
    }

    // Continuous slider via input event, stepper buttons and wheel.
    await slider.evaluate((el: HTMLInputElement) => {
      el.value = "800";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect(slider).toHaveValue("800");
    await expect.poll(articleWidth).toBe(800);
    await page.getByRole("button", { name: "Increase reading width" }).click();
    await expect(slider).toHaveValue("820");
    await expect.poll(articleWidth).toBe(820);
    await slider.hover();
    await page.mouse.wheel(0, -100);
    await expect(slider).toHaveValue("840");
    await expect.poll(articleWidth).toBe(840);

    // Preset highlight tracks exact preset measure from slider too.
    await slider.evaluate((el: HTMLInputElement) => {
      el.value = "900";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect(page.locator('[data-mode-width="wide"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Top nav links never move.
    const nextNav = await navLeft();
    nextNav.forEach((x, i) => expect(Math.abs(x - baselineNav[i])).toBeLessThanOrEqual(1));

    // Persists across reload and ClientRouter article swap.
    await page.reload();
    await expect.poll(articleWidth).toBe(900);
    await page.locator('#nav a[href="/articles/"]').click();
    await expect(page).toHaveURL(/\/articles\/$/);
    // Reading width is scoped: the reader's "wide" must not leak into the
    // articles scope, which keeps its own saved default.
    await expect(page.locator("html")).toHaveAttribute("data-layout-scope", "articles");
    await expect(page.locator("html")).toHaveAttribute("data-width", "medium");
    // Re-open the dock before using a sidebar article link.
    await page.locator("#sidebar-toggle").click();
    await page
      .locator('#knowledge-sidebar a[data-post="training-dynamics"]')
      .first()
      .click();
    await expect(page).toHaveURL(training);
    await expect(slider).toHaveValue("900");
    expect(
      await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue("--reader-width").trim(),
      ),
    ).toBe("900px");
    expect(await articleWidth()).toBeGreaterThan(740);
  });

  test("symmetric left/right edge handles drag, sync and persist", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(gradient);
    await page.evaluate(() => document.fonts.ready);
    // Collapse the dock so exact drag deltas are unconstrained by the TOC track.
    await page.locator("#sidebar-toggle").click();
    await page.locator(".page-column").evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((a) => a.finished));
    });
    await page.waitForTimeout(250);
    const article = page.locator(".reader article");
    const left = page.locator('[data-reader-edge="left"]');
    const right = page.locator('[data-reader-edge="right"]');
    await expect(left).toHaveAttribute("role", "separator");
    await expect(left).toHaveAttribute("aria-orientation", "vertical");
    await expect(left).toHaveAttribute("aria-valuemin", "560");
    await expect(left).toHaveAttribute("aria-valuemax", "1080");
    await expect(right).toHaveAttribute("aria-valuenow", "740");
    await expect(right).toHaveCSS("opacity", "0");

    const articleWidth = () =>
      article.evaluate((el) => Math.round(el.getBoundingClientRect().width));
    const handlePoint = async (handle: Locator) => {
      const box = (await handle.boundingBox())!;
      const top = Math.max(box.y, 120);
      const bottom = Math.min(box.y + box.height, 820);
      return { x: box.x + box.width / 2, y: (top + bottom) / 2 };
    };
    const dragHandle = async (
      handle: Locator,
      deltaX: number,
    ) => {
      const { x, y } = await handlePoint(handle);
      await page.mouse.move(x, y);
      await expect(handle).toHaveCSS("opacity", "1");
      await page.mouse.down();
      await page.mouse.move(x + deltaX, y, { steps: 8 });
      await page.mouse.up();
    };

    // Drag right edge outward: +40px mouse movement -> +80px article width.
    await dragHandle(right, 40);
    await expect.poll(articleWidth).toBe(820);
    await expect(right).toHaveAttribute("aria-valuenow", "820");
    expect(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem("sz:user-prefs:v1")!).layouts.reader.measure,
      ),
    ).toBe(820);

    // Drag left edge outward: -30px -> +60px width, synced into Aa slider.
    await dragHandle(left, -30);
    await expect.poll(articleWidth).toBe(880);
    await page.click("#reading-toggle");
    await expect(page.locator("#readerMeasure")).toHaveValue("880");
    await page.keyboard.press("Escape");

    // Drag left edge inward: +20px -> -40px width.
    await dragHandle(left, 20);
    await expect.poll(articleWidth).toBe(840);

    // Keyboard steps, Home/End and double-click reset.
    await right.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(right).toHaveAttribute("aria-valuenow", "820");
    await page.keyboard.press("Home");
    await expect(right).toHaveAttribute("aria-valuenow", "560");
    await page.keyboard.press("ArrowRight");
    await expect(right).toHaveAttribute("aria-valuenow", "580");
    await dragHandle(right, 0);
    await expect.poll(articleWidth).toBe(580);
    const resetPoint = await handlePoint(right);
    await page.mouse.move(resetPoint.x, resetPoint.y);
    await page.mouse.dblclick(resetPoint.x, resetPoint.y);
    await expect(right).toHaveAttribute("aria-valuenow", "740");
    await expect.poll(articleWidth).toBe(740);

    // Set a custom width by edge drag, persist across reload and ClientRouter.
    await dragHandle(right, 30); // +60px -> 800 (20px step grid)
    await expect.poll(articleWidth).toBe(800);
    await page.reload();
    await expect.poll(articleWidth).toBe(800);
    await page.locator("#sidebar-toggle").click();
    await page
      .locator('#knowledge-sidebar a[data-post="training-dynamics"]')
      .first()
      .click();
    await expect(page).toHaveURL(training);
    await expect(page.locator('[data-reader-edge="right"]')).toHaveAttribute(
      "aria-valuenow",
      "800",
    );
    // Handles on the newly swapped article are interactive too.
    await page.locator('[data-reader-edge="left"]').press("ArrowLeft");
    await expect(page.locator('[data-reader-edge="left"]')).toHaveAttribute(
      "aria-valuenow",
      "780",
    );

    // Zero horizontal overflow and hidden handles in print / compact widths.
    for (const width of [1280, 1440, 1728]) {
      await page.setViewportSize({ width, height: 900 });
      if (width === 1280 && (await page.locator("html").getAttribute("data-sidebar")) !== "open") {
        await page.locator("#sidebar-toggle").click();
      }
      await page.locator('[data-reader-edge="right"]').press("End");
      await fits(page);
    }
    await page.setViewportSize({ width: 900, height: 900 });
    await expect(page.locator('[data-reader-edge="right"]')).toBeHidden();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ media: "print" });
    await expect(page.locator('[data-reader-edge="right"]')).toHaveCSS(
      "display",
      "none",
    );
  });
});

test("home featured card matches its illustration to the topic", async ({
  page,
}) => {
  const feature = page.locator(".feature");
  const illustration = feature.locator(".illustration");
  for (const [width, height] of [
    [1440, 900],
    [931, 900],
    [390, 844],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(feature.locator("h2")).toHaveText(
      "Building Reliable AI Agents",
    );
    await expect(illustration).toHaveAttribute("data-illustration", "agents");
    // An agent article must never fall back to the optimization loss mesh.
    await expect(illustration.locator(".surface")).toHaveCount(0);
    await expect(illustration.locator("img")).toHaveCount(0);
    await expect(illustration.locator("svg")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    const before = (await illustration.boundingBox())!;
    expect(before.width).toBeGreaterThan(0);
    expect(before.height).toBeGreaterThan(0);
    for (const theme of ["light", "dark"]) {
      await choose(page.locator("#theme"), theme);
      await expect(illustration).toBeVisible();
      // The reserved frame keeps the card from moving when the theme flips.
      const after = (await illustration.boundingBox())!;
      expect(Math.abs(after.height - before.height), theme).toBeLessThanOrEqual(
        1,
      );
      expect(Math.abs(after.width - before.width), theme).toBeLessThanOrEqual(1);
      await fits(page);
    }
  }
});

test("home topics carry stable icons and localized discovery notes", async ({
  page,
}) => {
  await page.goto("/");
  const expected = [
    [
      "/topics/categories/ai-agents/",
      "network",
      "AI Agents",
      /tool contracts/i,
      /工具契约/,
    ],
    [
      "/topics/categories/llm-systems/",
      "layers",
      "LLM Systems",
      /prefill/i,
      /预填充/,
    ],
    [
      "/topics/categories/machine-learning/",
      "cube",
      "Machine Learning",
      /gradients/i,
      /梯度/,
    ],
  ] as const;
  const link = (href: string) => page.locator(`main .topic[href="${href}"]`);
  for (const [href, icon, name, en] of expected) {
    await expect(link(href)).toBeVisible();
    await expect(link(href)).toHaveAttribute("data-icon", icon);
    await expect(link(href).locator("strong")).toHaveText(name);
    await expect(link(href).locator("svg")).toHaveCount(1);
    await expect(link(href).locator(".topic-count")).toHaveText(/^\d+$/);
    await expect(link(href).locator(".topic-note")).toHaveText(en);
  }
  // Icons come from the category, so no two categories share a glyph.
  const glyphs = await page
    .locator("main .topic svg path")
    .evaluateAll((paths) => paths.map((path) => path.getAttribute("d")));
  expect(glyphs).toHaveLength(expected.length);
  expect(new Set(glyphs).size).toBe(glyphs.length);
  // The authored name stays English while the note follows the interface.
  await switchLanguage(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  for (const [href, , name, , zh] of expected) {
    await expect(link(href).locator("strong")).toHaveText(name);
    await expect(link(href).locator(".topic-note")).toHaveText(zh);
  }
  await fits(page);
  await switchLanguage(page);
  for (const [href, , , en] of expected)
    await expect(link(href).locator(".topic-note")).toHaveText(en);
});

test.describe("Wave 4 audit P1/P2 regression fixes", () => {
  test("sidebar splitter hit target never overlaps reader handles", async ({
    page,
  }) => {
    await page.goto(gradient);
    for (const width of [1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const mode of ["medium", "wide", "full"]) {
        if (
          (await page.locator("html").getAttribute("data-sidebar")) !== "open"
        ) {
          await page.locator("#sidebar-toggle").click();
        }
        await page.locator(`[data-mode-width="${mode}"]`).evaluate((el: HTMLButtonElement) => el.click());
        await page.waitForTimeout(250);
        await expect(page.locator("html")).toHaveAttribute("data-width", mode);
        const check = await page.evaluate(() => {
          const splitter = document.getElementById("sidebar-resize")!;
          const r = splitter.getBoundingClientRect();
          const points = [0.3, 0.5, 0.7].map((f) => [
            r.left + r.width / 2,
            r.top + r.height * f,
          ]);
          const hits = points.map(([x, y]) => {
            const el = document.elementFromPoint(x, y);
            return el?.id === "sidebar-resize";
          });
          const overlaps = Array.from(
            document.querySelectorAll<HTMLElement>(".reader-edge"),
          )
            .filter(
              (h) =>
                !h.hidden && getComputedStyle(h).display !== "none",
            )
            .some((h) => {
              const b = h.getBoundingClientRect();
              return b.left < r.right && b.right > r.left;
            });
          const articleBox = document
            .querySelector<HTMLElement>(".reader article")!
            .getBoundingClientRect();
          const coversProse = Array.from(
            document.querySelectorAll<HTMLElement>(".reader-edge"),
          )
            .filter(
              (h) =>
                !h.hidden && getComputedStyle(h).display !== "none",
            )
            .some((h) => {
              const b = h.getBoundingClientRect();
              return b.left < articleBox.right - 0.5 && b.right > articleBox.left + 0.5;
            });
          return { hits, overlaps, coversProse };
        });
        expect(check.hits, `${width}/${mode}`).toEqual([true, true, true]);
        expect(check.overlaps, `${width}/${mode}`).toBe(false);
        expect(check.coversProse, `${width}/${mode}`).toBe(false);
        await fits(page);
      }
    }
  });

  test("1280 ArrowRight never shrinks and custom measure clears presets", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(gradient);
    await expect(page.locator("html")).toHaveAttribute("data-sidebar", "open");
    const right = page.locator('[data-reader-edge="right"]');
    await expect(right).toHaveAttribute("aria-valuenow", "740");
    await right.focus();
    await page.keyboard.press("ArrowRight");
    const afterArrow = Number(await right.getAttribute("aria-valuenow"));
    expect(afterArrow).toBeGreaterThanOrEqual(740);
    expect(afterArrow).toBeGreaterThan(740);
    await right.press("End");
    const afterEnd = Number(await right.getAttribute("aria-valuenow"));
    expect(afterEnd).toBeGreaterThanOrEqual(afterArrow);

    // Off-preset custom width from Full leaves all 4 presets unpressed, persists.
    await page.click("#reading-toggle");
    await page.locator('[data-mode-width="full"]').click();
    await page.locator("#readerMeasure").evaluate((el: HTMLInputElement) => {
      el.value = "800";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const pressedNow = await page
      .locator("[data-mode-width]")
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-pressed")));
    expect(pressedNow).toEqual(["false", "false", "false", "false"]);
    await expect(page.locator("html")).toHaveAttribute("data-width", "custom");
    expect(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem("sz:user-prefs:v1")!).layouts.reader.width,
      ),
    ).toBe("custom");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-width", "custom");
    await page.click("#reading-toggle");
    await expect(page.locator("#readerMeasure")).toHaveValue("800");
    expect(
      await page
        .locator("[data-mode-width]")
        .evaluateAll((els) => els.map((e) => e.getAttribute("aria-pressed"))),
    ).toEqual(["false", "false", "false", "false"]);
  });

  test("immediate Cmd/Ctrl+K then Esc after search navigation focuses #open", async ({
    page,
  }) => {
    await page.goto("/");
    await page.locator("#open").click();
    const input = page.locator("#site-search input");
    await input.fill("momentum");
    await expect(page.locator("#results a").first()).toBeVisible();
    await page.locator("#results a").first().click();
    await expect(page.locator("#main-content")).toBeFocused();

    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.locator("#site-search")).toBeVisible();
    await expect(input).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("#site-search")).toBeHidden();
    await expect(page.locator("#open")).toBeFocused();
  });

  test("palette clean styles, >=16px input and visible focus boundary without legacy overrides", async ({
    page,
  }) => {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/");
      await page.locator("#open").click();
      const dialog = page.locator("#site-search");
      const input = dialog.locator("input");
      await expect(input).toBeFocused();
      expect(
        await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
      ).toBeGreaterThanOrEqual(16);
      await expect(input).toHaveCSS("border-top-width", "0px");
      await input.fill("momentum");
      await expect(dialog.locator("#results a").first()).toBeVisible();
      const activeBg = await dialog.locator("#results a.active").evaluate((el) => {
        const probe = document.createElement("span");
        probe.style.background = "var(--surface-selected)";
        document.body.append(probe);
        const expected = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return {
          bg: getComputedStyle(el).backgroundColor,
          expected,
          borderTop: getComputedStyle(el).borderTopWidth,
        };
      });
      expect(activeBg.bg).toBe(activeBg.expected);
      expect(activeBg.borderTop).toBe("0px");
      const row = dialog.locator(".search-row");
      await expect(row).toHaveCSS("box-shadow", "none");
      await expect(row).toHaveCSS("border-bottom-style", "solid");
      await expect(row).toHaveCSS("border-bottom-width", "1px");
      const accent = await row.locator("svg").first().evaluate((el) => {
        const probe = document.createElement("span");
        probe.style.color = "var(--accent)";
        el.parentElement!.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      });
      await expect(row).toHaveCSS("border-bottom-color", accent);
      await dialog.locator('[data-scope="all"]').focus();
      await expect(row).not.toHaveCSS("border-bottom-color", accent);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }
  });

  test("outward drag from constrained Full retains Full and live sidebar drag updates left-edge guard", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(gradient);
    await expect(page.locator("html")).toHaveAttribute("data-sidebar", "open");

    // F-002: widening the sidebar live hides the left reader handle immediately,
    // and narrowing it back restores the left handle without reloading.
    const leftEdge = page.locator('[data-reader-edge="left"]');
    await expect(leftEdge).toBeVisible();
    const splitter = page.locator("#sidebar-resize");
    const box1 = (await splitter.boundingBox())!;
    await page.mouse.move(box1.x + box1.width / 2, box1.y + box1.height / 2);
    await page.mouse.down();
    await page.mouse.move(box1.x + box1.width / 2 + 48, box1.y + box1.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(leftEdge).toBeHidden();

    const box2 = (await splitter.boundingBox())!;
    await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2);
    await page.mouse.down();
    await page.mouse.move(box2.x + box2.width / 2 - 48, box2.y + box2.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(leftEdge).toBeVisible();

    // F-001: outward drag from constrained Full retains Full (1080px) across reload.
    await page.locator('[data-mode-width="full"]').evaluate((el: HTMLButtonElement) => el.click());
    await expect(page.locator("html")).toHaveAttribute("data-width", "full");
    const rightEdge = page.locator('[data-reader-edge="right"]');
    const rBox = (await rightEdge.boundingBox())!;
    await page.mouse.move(rBox.x + rBox.width / 2, rBox.y + rBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(rBox.x + rBox.width / 2 + 40, rBox.y + rBox.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(page.locator("html")).toHaveAttribute("data-width", "full");
    expect(
      await page.evaluate(() => JSON.parse(localStorage.getItem("sz:user-prefs:v1")!)),
    ).toMatchObject({ layouts: { reader: { width: "full", measure: 1080 } } });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-width", "full");
  });
});
