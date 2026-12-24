import { expect, test, type Page } from "@playwright/test";

// Production smoke gate: every assertion runs against the preview server
// (baseURL) serving the fresh `dist/` build, except the explicit dev-server
// contract at the bottom. The build must stay free of Astro's dev toolbar,
// draft and showcase leaks, broken assets and runtime errors.
const DEV_ORIGIN = "http://127.0.0.1:4438";
const KEY_ROUTES = [
  "/",
  "/articles/",
  "/topics/",
  "/series/",
  "/archive/",
  "/about/",
  "/articles/reliable-agents/",
] as const;

function collectProblems(page: Page) {
  const problems: { console: string[]; pageErrors: string[]; requests: string[] } = {
    console: [],
    pageErrors: [],
    requests: [],
  };
  page.on("console", (message) => {
    if (message.type() === "error") problems.console.push(message.text());
  });
  page.on("pageerror", (error) => problems.pageErrors.push(String(error)));
  page.on("requestfailed", (request) =>
    problems.requests.push(
      `${request.url()} (${request.failure()?.errorText ?? "failed"})`,
    ),
  );
  page.on("response", (response) => {
    if (response.status() >= 400)
      problems.requests.push(`${response.status()} ${response.url()}`);
  });
  return problems;
}

test("key routes serve no dev toolbar and report no runtime problems", async ({
  page,
}) => {
  const problems = collectProblems(page);
  for (const path of KEY_ROUTES) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    const html = (await response!.text()).toLowerCase();
    expect(
      html,
      `${path}: production HTML must not reference the dev toolbar`,
    ).not.toContain("dev-toolbar");
    expect(await page.locator("astro-dev-toolbar").count(), path).toBe(0);
    expect(await page.locator("script[src*='dev-toolbar']").count(), path).toBe(
      0,
    );
  }
  expect(problems.console).toEqual([]);
  expect(problems.pageErrors).toEqual([]);
  expect(problems.requests).toEqual([]);
});

test("draft and showcase routes 404 and never leak into publication surfaces", async ({
  page,
  request,
}) => {
  for (const path of [
    "/articles/speculative-decoding/",
    "/articles/speculative-decoding",
    "/dev/components",
    "/dev/components/",
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(404);
  }

  for (const path of ["/", "/articles/", "/rss.xml", "/sitemap-0.xml", "/sitemap-index.xml"]) {
    const body = await (await request.get(path)).text();
    expect(body, path).not.toContain("speculative-decoding");
    expect(body, path).not.toContain("Speculative Decoding Working Notes");
    expect(body, path).not.toContain("/dev/components");
  }

  // The shared browser catalogs stay free of publication flags and drafts.
  await page.goto("/articles/");
  const catalogs = await page.evaluate(() => ({
    articles: document.getElementById("articles-catalog")!.textContent ?? "",
    discovery: document.getElementById("discovery-catalog")!.textContent ?? "",
  }));
  for (const [name, body] of Object.entries(catalogs)) {
    expect(body, name).not.toContain("speculative");
    expect(body, name).not.toMatch(/"draft"\s*:/);
  }

  // The production search index only counts the four published articles.
  const entry = await (await request.get("/pagefind/pagefind-entry.json")).json();
  expect(entry.languages.en.page_count).toBe(4);
});

test("static assets, hashed bundles and markdown exports return 200", async ({
  page,
  request,
}) => {
  const mark = await request.get("/mark.svg");
  expect(mark.status()).toBe(200);
  expect(mark.headers()["content-type"]).toContain("svg");

  for (const slug of [
    "gradient-descent",
    "llm-inference",
    "reliable-agents",
    "training-dynamics",
  ]) {
    const exported = await request.get(`/articles/${slug}.md`);
    expect(exported.status(), slug).toBe(200);
    expect((await exported.text()).startsWith("# ")).toBe(true);
  }

  for (const path of ["/", "/articles/gradient-descent/"]) {
    await page.goto(path);
    const assets = await page.evaluate(() => {
      const urls = new Set<string>();
      for (const link of document.querySelectorAll("link[href]"))
        if (link.getAttribute("href")?.includes("/_astro/"))
          urls.add(new URL((link as HTMLLinkElement).href, location.origin).toString());
      for (const script of document.querySelectorAll("script[src]"))
        if (script.getAttribute("src")?.includes("/_astro/"))
          urls.add(new URL((script as HTMLScriptElement).src, location.origin).toString());
      return [...urls];
    });
    expect(assets.length, `${path}: expected hashed bundles`).toBeGreaterThan(0);
    for (const asset of assets) {
      const response = await request.get(asset);
      expect(response.status(), asset).toBe(200);
    }
  }
});

test("production Pagefind search returns real bodies and rejects draft terms", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#open").click();
  const dialog = page.locator("#site-search");
  await expect(dialog).toBeVisible();
  const search = dialog.getByRole("searchbox");

  // A published body phrase returns its article with a text-only excerpt.
  await search.fill("deduplication");
  const articles = dialog.locator('#results a[data-kind="article"]');
  await expect(articles.first()).toBeVisible();
  await expect(articles.first()).toContainText("Building Reliable AI Agents");
  await expect(articles.first().locator(".excerpt")).toContainText(
    /deduplication/i,
  );

  // Draft vocabulary never surfaces from the production index. Multi-word
  // draft titles use Pagefind's exact-phrase quoting so English stemming of
  // individual words (decode, latency) cannot produce a partial match.
  for (const query of [
    "speculative",
    "draft",
    '"Speculative Decoding"',
    '"Acceptance and latency"',
  ]) {
    await search.fill(query);
    await expect(dialog.locator("p[role='status']"), query).toHaveText(
      "No results",
    );
    await expect(dialog.locator("#results a"), query).toHaveCount(0);
  }
});

test("development server keeps the Astro dev toolbar enabled", async ({
  page,
}) => {
  const response = await page.goto(`${DEV_ORIGIN}/`);
  expect(response?.status()).toBe(200);
  // Dev mode injects the toolbar entrypoint script and the client-side
  // custom element, headless browsers included.
  const html = await response!.text();
  expect(html).toContain("dev-toolbar/entrypoint.js");
  await expect(page.locator("astro-dev-toolbar")).toHaveCount(1);
});
