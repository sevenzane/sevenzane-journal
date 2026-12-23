import { test as base, expect, type Page } from "@playwright/test";
import { existsSync, readFileSync, readdirSync } from "node:fs";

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
const mobile = (page: Page) => page.viewportSize()!.width < 930;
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
  await page.locator("#nav").getByText(label, { exact: true }).click();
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
  expect(xml.match(/<item>/g)).toHaveLength(
    files.filter(
      (f) => f.startsWith("articles/") && f !== "articles/index.html",
    ).length,
  );
  expect(xml).toContain(gradient);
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
  await page.locator('a[href="/topics/categories/machine-learning/"]').click();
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
  await page.getByText("Neural Optimization").click();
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
  await expect(page.locator("h3")).toContainText([
    "December",
    "November",
    "October",
    "September",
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
  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.getByText("Copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "def descend",
  );
  if (mobile(page)) await page.locator("summary").click();
  await page.locator('.toc:visible a[href="#experiment"]').click();
  await expect(page).toHaveURL(gradient + "#experiment");
  const sim = page.locator(".simulator");
  await expect(page.locator("astro-island[ssr]")).toHaveCount(0);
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
  await sim.locator("select").selectOption("1");
  await sim.getByLabel(/Momentum/).fill("0");
  await sim.getByLabel(/Learning rate/).fill("0.5");
  await action("Step");
  await expect(sim.locator("strong")).toHaveText("Oscillating");
  await sim.getByLabel(/Learning rate/).fill("1");
  await action("Step");
  await action("Step");
  await expect(sim.locator("strong")).toHaveText("Diverging");
  await sim.locator("select").selectOption("2");
  const plot = sim.locator("svg").first();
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
  await expect(sim.locator("strong")).toHaveText("Converged");
  await fits(page);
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
      const theme = page.locator("#theme");
      await theme.selectOption("dark");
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
      await theme.selectOption("light");
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
      await theme.selectOption("system");
      await page.emulateMedia({ colorScheme: "dark" });
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await page.reload();
      await expect(theme).toHaveValue("system");
    },
  );
}
test("Pagefind searches the published bodies only", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Control+k");
  const search = page.getByRole("searchbox");
  await expect(search).toBeFocused();
  await search.fill("deduplication");
  await expect(page.locator("#results a")).toContainText([
    "Building Reliable AI Agents",
  ]);
  const snippet = page.locator("#results a span").first();
  await expect(snippet).toContainText(/deduplication/i);
  await expect(snippet.locator("*")).toHaveCount(0);
  await fits(page);
  await page.mouse.click(4, 4);
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.locator("#open").click();
  await search.fill("Speculative Decoding");
  await expect(page.getByRole("status")).toHaveText("No results");
  await expect(page.locator("#results a")).toHaveCount(0);
  await search.fill("Proposalverification");
  await expect(page.getByRole("status")).toHaveText("No results");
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
    if (mobile(page) && path === gradient)
      expect(widths.table).toBeGreaterThan(widths.wrap);
    else expect(widths.table).toBe(widths.wrap);
    await fits(page);
  }
});
