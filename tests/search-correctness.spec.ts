import { test, expect, type Page } from "@playwright/test";

type SearchWindow = Window & {
  __releaseSearch?: () => void;
  __searchPending?: boolean;
  __searchCalled?: number;
  __dataCalls?: number;
};

const dialogOf = (page: Page) => page.locator("#site-search");
const statusOf = (page: Page) => page.locator("#site-search [role=status]");

async function openSearch(page: Page) {
  await page.goto("/");
  await page.locator("#open").click();
  await expect(dialogOf(page).getByRole("searchbox")).toBeFocused();
}

async function runQuery(page: Page, value: string, searching = "Searching…") {
  const state = await dialogOf(page)
    .getByRole("searchbox")
    .evaluate((el, next: string) => {
      const input = el as HTMLInputElement;
      input.focus();
      input.value = next;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return document.querySelector("#site-search [role=status]")?.textContent;
    }, value);
  expect(state, value).toBe(searching);
  return statusOf(page);
}

async function excerptMarks(page: Page) {
  return page.locator("#results .excerpt").evaluateAll((excerpts) =>
    excerpts.flatMap((excerpt) =>
      Array.from(CSS.highlights?.get("search-match") ?? [])
        .filter((range) => excerpt.contains(range.startContainer))
        .map((range) => range.toString()),
    ),
  );
}

test("production search rejects implausible prefixes and keeps real stems, plurals and nouns", async ({
  page,
}) => {
  await openSearch(page);
  const cases = [
    { query: "art", count: 0 },
    { query: "article", count: 0 },
    { query: "optimization", count: 1 },
    { query: "optimi", count: 1 },
    { query: "rates", count: 2 },
    { query: "gradient", count: 2 },
    { query: "(gradient)", count: 2 },
    { query: "'gradient'", count: 2 },
    { query: "(KV)", count: 1 },
    { query: "K/V", count: 1 },
    { query: "momentum", count: 2 },
    { query: "deduplication", count: 1 },
    { query: "speculative", count: 0 },
    { query: "draft", count: 0 },
    { query: "Loading", count: 0 },
    { query: '"Speculative Decoding"', count: 0 },
    { query: '"Proposalverification"', count: 0 },
    { query: '"Acceptance and latency"', count: 0 },
  ];
  for (const item of cases) {
    const status = await runQuery(page, item.query);
    const mixed = item.query === "optimization" || item.query === "optimi";
    await expect(status, item.query).toHaveText(
      mixed ? "1 article · 3 topics" : item.count ? `${item.count} found` : "No results",
    );
    await expect(page.locator('#results a[data-kind="article"]'), item.query)
      .toHaveCount(item.count);
    await expect(page.locator("#results a"), item.query)
      .toHaveCount(item.count + (mixed ? 3 : 0));
    const marks = await excerptMarks(page);
    if (item.count) {
      expect(marks.length, item.query).toBeGreaterThan(0);
      for (const mark of marks) {
        expect(mark, item.query).not.toBe("");
        expect(mark, item.query).toBe(
          mark.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, ""),
        );
      }
    } else {
      expect(marks, item.query).toEqual([]);
      expect(
        await page.evaluate(() => CSS.highlights?.has("search-match") ?? false),
        item.query,
      ).toBe(false);
    }
    if (item.query === "optimization") {
      const hit = page.locator('#results a[data-kind="article"]');
      await expect(hit).toHaveAttribute("href", "/articles/training-dynamics/");
      await expect(hit.locator("strong")).toHaveText(
        "Training Dynamics and Learning Rate Schedules",
      );
      await expect(hit.locator(".excerpt")).toContainText("optimizer");
      expect(marks).toEqual(["optimizer", "optimizer"]);
    }
    if (item.query === "rates") {
      await expect(
        page.locator('#results a[href="/articles/gradient-descent/"] .excerpt'),
      ).toContainText("Rates,");
      expect(marks).toContain("Rates");
    }
    if (item.query === "momentum") {
      await expect(
        page.locator('#results a[href="/articles/gradient-descent/"] .excerpt'),
      ).toContainText("Momentum.");
      expect(marks).toContain("Momentum");
    }
    if (item.query === "deduplication") {
      await expect(page.locator("#results .excerpt")).toContainText(
        "deduplication.",
      );
      expect(marks).toEqual(["deduplication"]);
    }
  }
});

test("excerpt highlights trim outer whitespace and punctuation without altering visible text", async ({
  page,
}) => {
  await page.route("**/pagefind/pagefind.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
        export function search() {
          return Promise.resolve({
            results: [{
              data: async () => ({
                url: "/articles/training-dynamics/",
                excerpt: "alpha <mark> momentum </mark> beta <mark>gradient,</mark> gamma &amp; &lt;em&gt;delta&lt;/em&gt;",
                meta: { title: "Training Dynamics and Learning Rate Schedules" },
              }),
            }],
          });
        }
      `,
    }),
  );
  await openSearch(page);
  const status = await runQuery(page, "momentum");
  await expect(status).toHaveText("1 found");
  const excerpt = page.locator("#results .excerpt");
  await expect(excerpt).toHaveCount(1);
  expect(await excerpt.textContent()).toBe(
    "alpha  momentum  beta gradient, gamma & <em>delta</em>",
  );
  await expect(excerpt.locator("*")).toHaveCount(0);
  expect(await excerptMarks(page)).toEqual(["momentum", "gradient"]);
});

test("closing while a query is debounced cancels the pending search", async ({
  page,
}) => {
  await page.route("**/pagefind/pagefind.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
        window.__searchCalled = 0;
        export function search() {
          window.__searchCalled += 1;
          return Promise.resolve({ results: [] });
        }
      `,
    }),
  );
  await openSearch(page);
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>("#site-search input")!;
    const dialog = document.querySelector<HTMLDialogElement>("#site-search")!;
    input.value = "momentum";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    dialog.close();
  });
  await expect(dialogOf(page)).toBeHidden();
  await expect(page.locator("#open")).toBeFocused();
  await page.waitForTimeout(350);
  expect(
    await page.evaluate(() => (window as SearchWindow).__searchCalled ?? 0),
  ).toBe(0);
  expect(
    await page.evaluate(() => CSS.highlights?.has("search-match") ?? false),
  ).toBe(false);
});

test("closing during a pending Pagefind request cannot recreate highlights", async ({
  page,
}) => {
  await page.route("**/pagefind/pagefind.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
        window.__dataCalls = 0;
        window.__searchPending = false;
        export function search() {
          window.__searchPending = true;
          return new Promise((resolve) => {
            window.__releaseSearch = () => resolve({
              results: [{
                data: async () => {
                  window.__dataCalls += 1;
                  return {
                    url: "/articles/gradient-descent/",
                    excerpt: "Keep <mark>momentum</mark> visible.",
                    meta: { title: "Gradient Descent, Learning Rates, and Momentum" },
                  };
                },
              }],
            });
          });
        }
      `,
    }),
  );
  await openSearch(page);
  await dialogOf(page).getByRole("searchbox").fill("momentum");
  await page.waitForFunction(
    () => (window as SearchWindow).__searchPending === true,
  );
  await page.keyboard.press("Escape");
  await expect(dialogOf(page)).toBeHidden();
  await expect(page.locator("#open")).toBeFocused();
  await page.evaluate(() => (window as SearchWindow).__releaseSearch?.());
  await page.waitForTimeout(150);
  expect(
    await page.evaluate(() => (window as SearchWindow).__dataCalls ?? 0),
  ).toBe(0);
  expect(
    await page.evaluate(() => CSS.highlights?.has("search-match") ?? false),
  ).toBe(false);
  await expect(page.locator("#results a")).toHaveCount(0);
});

test("rapid typing keeps only the final query results", async ({ page }) => {
  await openSearch(page);
  const input = dialogOf(page).getByRole("searchbox");
  await input.fill("a");
  await input.fill("art");
  await input.fill("gradient");
  const status = statusOf(page);
  await expect(status).toHaveText("2 found");
  await expect(page.locator("#results a")).toHaveCount(2);
  const titles = await page.locator("#results strong").allInnerTexts();
  expect(titles.sort()).toEqual(
    [
      "Gradient Descent, Learning Rates, and Momentum",
      "Training Dynamics and Learning Rate Schedules",
    ].sort(),
  );
  const marks = await excerptMarks(page);
  expect(marks.length).toBeGreaterThan(0);
  for (const mark of marks) expect(mark.toLowerCase()).toContain("gradient");
  await page.waitForTimeout(300);
  await expect(status).toHaveText("2 found");
  await expect(page.locator("#results a")).toHaveCount(2);
  expect((await page.locator("#results strong").allInnerTexts()).sort()).toEqual(
    titles,
  );
});

for (const locale of ["en", "zh-CN"] as const) {
  test(`direct load in the ${locale} locale runs the first search`, async ({
    page,
  }) => {
    await page.addInitScript((value) => {
      try {
        localStorage.setItem("locale", value);
      } catch {}
    }, locale);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await page.locator("#open").click();
    await expect(dialogOf(page).getByRole("searchbox")).toBeFocused();
    const zh = locale === "zh-CN";
    const status = await runQuery(
      page,
      "optimization",
      zh ? "搜索中…" : "Searching…",
    );
    await expect(status).toHaveText(
      zh ? "1 篇文章 · 3 个主题" : "1 article · 3 topics",
    );
    const hit = page.locator('#results a[data-kind="article"]');
    await expect(hit).toHaveCount(1);
    await expect(hit).toHaveAttribute("href", "/articles/training-dynamics/");
    await expect(hit.locator("strong")).toHaveText(
      "Training Dynamics and Learning Rate Schedules",
    );
    await expect(hit.locator(".excerpt")).toContainText("optimizer");
    expect(await excerptMarks(page)).toEqual(["optimizer", "optimizer"]);
  });
}

test("production Pagefind failure reports unavailable and zero options", async ({
  page,
}) => {
  await page.route("**/pagefind/pagefind.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: 'export function search() { throw new Error("Index unavailable"); }',
    }),
  );
  await openSearch(page);
  const status = await runQuery(page, "optimization");
  await expect(status).toHaveText(
    "Search is unavailable. Please try again later.",
  );
  await expect(dialogOf(page).getByRole("option")).toHaveCount(0);
  await expect(page.locator("#results a")).toHaveCount(0);
});
