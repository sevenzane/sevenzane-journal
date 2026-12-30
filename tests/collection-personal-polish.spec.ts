import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Locator, type Page } from "@playwright/test";

// F14 Track B — collection and personal page distinctiveness: the About
// colophon, series syllabus spine, elevated Topics cards, archive timeline
// rail, editorial 404 and the responsive axe sweep. Track A owns every src/
// change; this suite only exercises the contracts locked in the F14 spec.
const experiment = "/articles/gradient-descent/#experiment";
const seriesPath = "/series/neural-optimization/";
const missing = "/missing-page/";
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] as const;
const widths = [320, 390, 931, 1280, 1440, 1728] as const;
const matrixRoutes = [
  "/about/",
  "/topics/",
  "/series/",
  seriesPath,
  "/archive/",
  missing,
] as const;

const iconPaths = {
  network:
    "M6 6h12M6 8l5 9m7-9-5 9M7 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M22 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M15 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  cube: "M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10",
  layers: "M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  concept:
    "M12 2 2 8l10 6 10-6-10-6ZM2 12l10 6 10-6M2 16l10 6 10-6",
} as const;

// Design slices must not add console noise, so mirror the e2e audit fixture.
const test = base.extend<{ audit: void }>({
  audit: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        // Chromium also logs a failed resource for the intentionally missing document.
        if (
          message.type() === "error" &&
          !(
            message.location().url.endsWith("/missing-page/") &&
            message.text().includes("404")
          )
        )
          errors.push(message.text() + " " + message.location().url);
      });
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

// Every test drives its own viewport sizes, including the 320/390px passes, so
// the mobile project would only duplicate the desktop run.
test.skip(
  ({ viewport }) => (viewport?.width ?? 0) < 931,
  "the desktop project also drives the narrow viewport passes",
);

type Locale = "en" | "zh-CN";
type Theme = "light" | "dark";
type Preferences = {
  locale: Locale;
  theme: Theme;
  fontScale?: number;
};

async function prepare(page: Page, preferences: Preferences) {
  await page.addInitScript((prefs) => {
    localStorage.setItem("theme", prefs.theme);
    localStorage.setItem("locale", prefs.locale);
    localStorage.setItem(
      "sz:user-prefs:v1",
      JSON.stringify({
        version: 1,
        fontScale: prefs.fontScale ?? 1,
        leading: 1.8,
        layouts: { reader: { width: "medium", measure: 740 } },
      }),
    );
  }, preferences);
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

async function tokenBackground(page: Page, name: string) {
  return page.evaluate((token) => {
    const probe = document.createElement("span");
    probe.style.backgroundColor = `var(--${token})`;
    document.body.append(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  }, name);
}

async function tokenBorderColor(page: Page, name: string) {
  return page.evaluate((token) => {
    const probe = document.createElement("span");
    probe.style.border = `1px solid var(--${token})`;
    document.body.append(probe);
    const value = getComputedStyle(probe).borderTopColor;
    probe.remove();
    return value;
  }, name);
}

async function probeStyle(page: Page, property: string, value: string) {
  return page.evaluate(
    ({ property, value }) => {
      const probe = document.createElement("span");
      probe.style.setProperty(property, value);
      document.body.append(probe);
      const computed = getComputedStyle(probe).getPropertyValue(property);
      probe.remove();
      return computed;
    },
    { property, value },
  );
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

function formatViolations(
  violations: Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"],
) {
  return violations
    .map(
      (violation) =>
        `${violation.id} (${violation.impact ?? "unknown"}): ${violation.nodes
          .map((node) => node.target.join(" "))
          .join(", ")}`,
    )
    .join("\n");
}

async function expectNoAxeViolations(page: Page, context: string) {
  await settle(page);
  const { violations } = await new AxeBuilder({ page })
    .withTags([...wcagTags])
    .analyze();
  expect(violations, `${context}\n${formatViolations(violations)}`).toEqual([]);
}

// A real key press is the only reliable way to reach :focus-visible, so step
// onto the target and back with the keyboard instead of focusing it directly.
async function focusWithRing(page: Page, selector: string) {
  const target = page.locator(selector).first();
  await target.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(target).toBeFocused();
  expect(
    await target.evaluate((element) => element.matches(":focus-visible")),
    `${selector} keeps a visible focus ring`,
  ).toBe(true);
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

async function usesStatusSuccess(page: Page, locator: Locator) {
  const tokens = [
    await tokenColor(page, "status-success"),
    await tokenBackground(page, "status-success-bg"),
    await tokenBorderColor(page, "status-success-border"),
  ];
  const values = await locator.evaluate((element) => {
    const css = getComputedStyle(element);
    return [
      css.color,
      css.backgroundColor,
      css.borderTopColor,
      css.borderRightColor,
      css.borderBottomColor,
      css.borderLeftColor,
    ];
  });
  return values.some((value) => tokens.includes(value));
}

test("About colophon reports real journal facts in EN and ZH without a collection header", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page, { locale: "en", theme: "light" });

  await page.goto("/");
  await expect(page.locator(".collection-header")).toHaveCount(0);

  await page.goto("/about/");
  await expect(page.locator(".collection-header")).toHaveCount(0);
  const colophon = page.locator("header.about-colophon");
  await expect(colophon).toHaveCount(1);

  const mark = colophon.locator(".about-mark");
  const markImage = mark.locator("img");
  await expect(markImage).toHaveAttribute("src", "/mark.svg");
  await expect(markImage).toHaveAttribute("width", "36");
  await expect(markImage).toHaveAttribute("height", "36");
  await expect(mark).toHaveCSS("padding", "4px");
  await expect(mark).toHaveCSS(
    "border-radius",
    await probeStyle(page, "border-radius", "var(--radius-card)"),
  );

  await expect(colophon.locator("h1.about-title")).toHaveText("About");
  await expect(colophon.locator("p").first()).toHaveText(
    "A personal journal of technology, research, ideas, and interactive learning.",
  );

  // The ledger reports published journal facts only, in mono count rhythm.
  const ledger = colophon.locator(".about-ledger");
  await expect(ledger).toHaveCount(1);
  await expect(ledger).toHaveAttribute("data-pagefind-ignore", "");
  await expect(ledger).toContainText(/4\s*articles/);
  await expect(ledger).toContainText(/3\s*topics/);
  await expect(ledger).toContainText(/1\s*series/);
  await expect(ledger).toContainText("Dec 19, 2026");
  await expect(ledger).not.toContainText("Speculative");
  await expect(ledger).not.toContainText("draft");

  // Focus card carries the real site.focus copy, never invented biography.
  const focusCard = page.locator(".about-focus-card");
  await expect(focusCard).toHaveCount(1);
  await expect(focusCard).toContainText(
    "I write to understand how AI systems work",
  );

  // Four area cards map to the configured icons and mono 01..04 indices.
  const grid = page.locator(".about-area-grid");
  await expect(grid).toHaveCount(1);
  const areaCards = grid.locator(".about-area-card");
  await expect(areaCards).toHaveCount(4);
  const expectedIcons = [
    iconPaths.network,
    iconPaths.cube,
    iconPaths.layers,
    iconPaths.concept,
  ];
  const mono = await probeStyle(page, "font-family", "var(--mono)");
  for (const [index, card] of (await areaCards.all()).entries()) {
    await expect(card.locator("svg path")).toHaveCount(1);
    await expect(card.locator("svg path")).toHaveAttribute(
      "d",
      expectedIcons[index],
    );
    const label = String(index + 1).padStart(2, "0");
    await expect(card).toContainText(label);
    const indexFont = await card.evaluate((element, label) => {
      const candidates = [
        element,
        ...Array.from(element.querySelectorAll<HTMLElement>("*")),
      ];
      const hit = candidates.find(
        (node) => node.textContent?.trim() === label,
      );
      return hit ? getComputedStyle(hit).fontFamily : null;
    }, label);
    expect(indexFont, `${label} index uses the mono face`).toBe(mono);
  }
  await expect(grid).toHaveCSS("display", "grid");
  const desktopGrid = await grid.evaluate((element) => {
    const boxes = Array.from(
      element.querySelectorAll<HTMLElement>(".about-area-card"),
    ).map((card) => card.getBoundingClientRect());
    return {
      columns: getComputedStyle(element)
        .gridTemplateColumns.split(" ")
        .filter(Boolean).length,
      rows: new Set(boxes.map((box) => Math.round(box.top))).size,
      cols: new Set(boxes.map((box) => Math.round(box.left))).size,
    };
  });
  expect(desktopGrid).toEqual({ columns: 2, rows: 2, cols: 2 });

  // The area cards are static: hovering never lifts them.
  await page.mouse.move(2, 2);
  const firstArea = areaCards.first();
  await firstArea.scrollIntoViewIfNeeded();
  const restShadow = await firstArea.evaluate(
    (element) => getComputedStyle(element).boxShadow,
  );
  await settle(page);
  expect((await transformOf(firstArea)).raw).toBe("none");
  await firstArea.hover();
  await settle(page);
  expect((await transformOf(firstArea)).raw).toBe("none");
  expect(
    await firstArea.evaluate((element) => getComputedStyle(element).boxShadow),
  ).toBe(restShadow);
  await page.mouse.move(2, 2);

  // The area grid collapses to one column below 600px.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.fonts.ready);
  const mobileColumns = await grid.evaluate(
    (element) =>
      getComputedStyle(element)
        .gridTemplateColumns.split(" ")
        .filter(Boolean).length,
  );
  expect(mobileColumns).toBe(1);
  await fits(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  // Link grid targets resolve and keep 44px rows.
  const linkGrid = page.locator(".about-link-grid");
  await expect(linkGrid).toHaveCount(1);
  const gridLinks = linkGrid.locator("a");
  await expect(gridLinks).toHaveCount(3);
  const hrefs = await gridLinks.evaluateAll((links) =>
    links.map((link) => link.getAttribute("href")),
  );
  expect(hrefs).toEqual(["/articles/", "/archive/", "/rss.xml"]);
  for (const link of await gridLinks.all())
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  for (const href of hrefs) {
    const response = await page.request.get(
      new URL(href!, page.url()).toString(),
    );
    expect(response.status(), href ?? "missing href").toBe(200);
  }

  // The project card links the real experiment and shows the real article
  // description resolved by stripping the hash fragment.
  const project = page.locator(".about-project-card");
  await expect(project).toContainText(
    "Follow a single parameter down a loss curve and see when a larger step causes oscillation or divergence.",
  );
  const projectLink = page.locator(
    `main a[href="${experiment}"]`,
  );
  await expect(projectLink).toHaveCount(1);
  await expect(projectLink).toContainText("Interactive gradient descent");
  await projectLink.click();
  await expect(page).toHaveURL(experiment);
  await expect(page.locator("#experiment")).toBeVisible();

  // Localized colophon facts and project title switch to ZH with the page.
  await page.goto("/about/");
  await expect(colophon.locator("h1.about-title")).toHaveText("About");
  await switchLanguage(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(colophon.locator("h1.about-title")).toHaveText("关于");
  await expect(colophon.locator("p").first()).toHaveText(
    "一本关于技术、研究、思想与交互式学习的个人期刊。",
  );
  await expect(ledger).toContainText(/4\s*篇文章/);
  await expect(ledger).toContainText(/3\s*个主题/);
  await expect(ledger).toContainText(/1\s*个系列/);
  await expect(ledger).toContainText("2026年12月19日");
  await expect(focusCard).toContainText("我写作，是为了理解 AI 系统如何运作");
  await expect(page.locator(".about-project-card")).toContainText(
    "交互式梯度下降",
  );
  await fits(page);
});

test("series syllabus spine numbers chapters and marks completion with muted titles and success tokens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page, { locale: "en", theme: "light" });
  await page.goto(seriesPath);

  const spine = page.locator("ol.syllabus-spine");
  await expect(spine).toHaveCount(1);
  const items = spine.locator(
    "li.syllabus-item.row[data-chapter-row]",
  );
  await expect(items).toHaveCount(2);
  await expect(items.locator(".syllabus-node")).toHaveText(["01", "02"]);
  for (const item of await items.all()) {
    await expect(item.locator(".chapter-card")).toHaveCount(1);
    await expect(item.locator(".chapter-kicker")).toHaveCount(1);
  }
  await expect(items.first().locator(".chapter-kicker")).toContainText("Part 1");
  await expect(items.first().locator(".chapter-kicker")).toContainText(
    /min read/,
  );
  await expect(items.nth(1).locator(".chapter-kicker")).toContainText(
    "Part 2",
  );

  const boxes = page.locator("input[data-chapter-complete]");
  await expect(boxes).toHaveCount(2);
  for (const label of await page.locator(".chapter-complete").all())
    expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  const first = items.first();
  await expect(first).toHaveAttribute("data-completed", "false");
  await boxes.first().check();
  await expect(first).toHaveAttribute("data-completed", "true");
  await settle(page);

  // The completed title stays strictly at var(--muted); success tokens live
  // on the spine node and the checked completion control instead.
  const muted = await tokenColor(page, "muted");
  await expect(first.locator("h3 a")).toHaveCSS("color", muted);
  await expect(first.locator("h3 a")).toHaveText(
    "Gradient Descent, Learning Rates, and Momentum",
  );
  expect(
    await usesStatusSuccess(page, first.locator(".syllabus-node")),
    "completed node adopts the status-success token family",
  ).toBe(true);
  expect(
    await usesStatusSuccess(page, first.locator(".chapter-complete")),
    "checked completion control adopts the status-success token family",
  ).toBe(true);
  // The second chapter stays neutral.
  expect(
    await usesStatusSuccess(page, items.nth(1).locator(".syllabus-node")),
    "incomplete node stays neutral",
  ).toBe(false);

  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".series-progress-panel")).toBeHidden();
  await expect(page.locator(".chapter-complete").first()).toBeHidden();
  await expect(page.locator(".series-cta").first()).toBeHidden();
  await expect(first.locator("h3 a")).toBeVisible();
  await expect(first.locator("h3 a")).toHaveCSS(
    "color",
    await tokenColor(page, "muted"),
  );
  expect(
    await first.evaluate((element) => {
      const card = element.querySelector(".chapter-card")!;
      return [card, element].map(
        (node) => getComputedStyle(node).breakInside,
      );
    }),
  ).toContain("avoid");
  await page.emulateMedia({ media: null });
  await fits(page);
});

test("series path art frames the illustration with a 10px mat and Surface focus-within", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page, { locale: "en", theme: "light" });
  await page.goto("/series/");

  const card = page.locator(
    ".series-path-card[data-series-id='neural-optimization']",
  );
  await expect(card).toHaveCount(1);
  const art = card.locator(".series-path-art");
  await expect(art).toHaveCount(1);
  await expect(art).toHaveCSS("border-radius", "10px");
  await expect(art.locator(".illustration")).toHaveAttribute(
    "data-illustration",
    "surface",
  );

  const artwork = art.locator(".illustration");
  const mesh = artwork.locator(".surface-mesh");
  const ring = artwork.locator(".surface-ring").first();
  const meshOpacity = () =>
    mesh.evaluate((element) => parseFloat(getComputedStyle(element).opacity));
  await settle(page);
  expect(await meshOpacity()).toBeCloseTo(0.68, 2);
  expect(await transformOf(ring)).toMatchObject({ a: expect.closeTo(1, 2) });

  await focusWithRing(page, ".series-path-card h2 a");
  await settle(page);
  expect(await meshOpacity()).toBeCloseTo(0.88, 2);
  await expect
    .poll(async () => Math.abs((await transformOf(ring)).a - 1.32))
    .toBeLessThan(0.05);

  // Print keeps the framed art and headline while dropping progress chrome.
  await page.emulateMedia({ media: "print" });
  await expect(card.locator("h2 a")).toBeVisible();
  await expect(card.locator(".series-progress")).toBeHidden();
  await expect(card.locator(".series-cta")).toBeHidden();
  expect((await transformOf(ring)).raw).toBe("none");
  await page.emulateMedia({ media: null });
  await fits(page);
});

test("topics cards stay equal at rest, allow text selection and keep subcategories clickable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page, { locale: "en", theme: "light" });
  await page.goto("/topics/");
  await page.mouse.move(2, 2);

  const cards = page.locator(".category-card");
  await expect(cards).toHaveCount(3);

  // Equal heights and pinned footer bottoms at rest, before any hover lift.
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
  expect(rows.some((row) => row.length > 1)).toBe(true);
  for (const row of rows.filter((group) => group.length > 1)) {
    for (const item of row) {
      expect(Math.abs(item.height - row[0].height)).toBeLessThanOrEqual(1);
      expect(
        Math.abs(item.footerBottom - row[0].footerBottom),
      ).toBeLessThanOrEqual(1);
    }
  }

  // Elevated card surface and 36x36 accent-wash icon well.
  const elevated = await cards.first().evaluate((element) => {
    const css = getComputedStyle(element);
    return {
      background: css.backgroundColor,
      shadow: css.boxShadow,
      position: css.position,
      isolation: css.isolation,
    };
  });
  expect(elevated.background).toBe(
    await tokenBackground(page, "surface-elevated"),
  );
  expect(elevated.shadow).toBe(
    await probeStyle(page, "box-shadow", "var(--shadow-card)"),
  );
  expect(elevated.shadow).not.toBe("none");
  expect(elevated.position).toBe("relative");
  expect(elevated.isolation).toBe("isolate");

  const accentWash = await tokenBackground(page, "accent-wash");
  for (const card of await cards.all()) {
    const well = card.locator(".category-icon-well");
    await expect(well).toHaveCount(1);
    await expect(well.locator("svg")).toHaveCount(1);
    await expect(card.locator(".category-card-head svg")).toHaveCount(1);
    const box = (await well.boundingBox())!;
    expect(Math.abs(box.width - 36), "icon well width").toBeLessThanOrEqual(0.5);
    expect(Math.abs(box.height - 36), "icon well height").toBeLessThanOrEqual(
      0.5,
    );
    await expect(well).toHaveCSS("background-color", accentWash);
  }

  for (const link of await cards.locator("h3 a").all()) {
    expect(await link.evaluate((el) => getComputedStyle(el, "::after").content))
      .toBe("none");
  }

  const agents = page.locator('.category-card[data-category="ai-agents"]');
  const description = agents.locator(".category-description");
  await description.hover();
  await settle(page);
  const box = (await description.boundingBox())!;
  await page.mouse.move(box.x + 3, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + 110, box.y + 12, { steps: 10 });
  await page.mouse.up();
  await settle(page);
  await expect(page).toHaveURL("/topics/");
  const selected = await page.evaluate(() => window.getSelection()!.toString().trim());
  expect(selected.length).toBeGreaterThan(0);
  await expect(description).toContainText(selected);

  await description.click();
  await expect(page).toHaveURL("/topics/categories/ai-agents/");

  await page.goto("/topics/");
  await page
    .locator(
      '.category-card[data-category="machine-learning"] .category-children a[href$="/optimization/"]',
    )
    .click();
  await expect(page).toHaveURL(
    "/topics/categories/machine-learning/optimization/",
  );

  // Plain tag chips: transparent, borderless, 44px tall and tabular counts.
  await page.goto("/topics/");
  const tags = page.locator("#tags a");
  const tagCount = await tags.count();
  expect(tagCount).toBeGreaterThan(0);
  const mono = await probeStyle(page, "font-family", "var(--mono)");
  for (const tag of await tags.all()) {
    await expect(tag.locator("span")).toHaveText(/^\d+$/);
    await expect(tag).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(tag).toHaveCSS("border-top-width", "0px");
    expect((await tag.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(tag.locator("span")).toHaveCSS(
      "font-variant-numeric",
      "tabular-nums",
    );
    await expect(tag.locator("span")).toHaveCSS("font-family", mono);
    await expect(tag).toHaveCSS("transform", "none");
  }
  const firstTag = tags.first();
  await firstTag.hover();
  await settle(page);
  await expect(firstTag).toHaveCSS("color", await tokenColor(page, "accent"));
  await expect(firstTag).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(firstTag).toHaveCSS("border-top-width", "0px");
  await expect(firstTag).toHaveCSS("transform", "none");

  // Pointer-gated hover lift and arrow nudge are positive under no-preference
  // and fully off under reduced motion.
  await page.mouse.move(2, 2);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await settle(page);
  await expect(firstTag).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const firstCard = cards.first();
  const arrow = firstCard.locator(".category-arrow");
  const arrowSvg = firstCard.locator(".category-arrow svg");
  expect((await transformOf(firstCard)).raw).toBe("none");
  await firstCard.hover();
  await settle(page);
  await expect
    .poll(async () => Math.abs((await transformOf(firstCard)).f + 2))
    .toBeLessThan(0.1);
  await expect
    .poll(async () => {
      const wrapper = await transformOf(arrow);
      const svg = await transformOf(arrowSvg);
      return Math.max(Math.abs(wrapper.e), Math.abs(svg.e));
    })
    .toBeCloseTo(3, 1);

  await page.mouse.move(2, 2);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await settle(page);
  await firstCard.hover();
  await settle(page);
  expect((await transformOf(firstCard)).raw).toBe("none");
  expect((await transformOf(arrow)).raw).toBe("none");
  expect((await transformOf(arrowSvg)).raw).toBe("none");
  await page.mouse.move(2, 2);
  await page.emulateMedia({ reducedMotion: null });
  await fits(page);
});

test("topics child hover and keyboard focus keep softened parent presence and pill cues", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page, { locale: "en", theme: "light" });
  await page.goto("/topics/");
  await page.mouse.move(2, 2);
  await settle(page);

  const card = page.locator('.category-card[data-category="machine-learning"]');
  const child = card.locator('.category-children a[href$="/optimization/"]');
  const titleLink = card.locator("h3 a");
  const count = child.locator(".category-child-count");
  const arrow = card.locator(".category-arrow");
  await expect(child).toHaveCount(1);

  const restingBorder = await tokenBorderColor(page, "border-subtle");
  const softenedBorder = await probeStyle(
    page,
    "color",
    "color-mix(in srgb, var(--accent) 22%, var(--border-control))",
  );
  const pillBg = await probeStyle(
    page,
    "background-color",
    "color-mix(in srgb, var(--accent) 8%, transparent)",
  );
  const accent = await tokenColor(page, "accent");
  const ink = await tokenColor(page, "ink");
  const restingShadow = await probeStyle(page, "box-shadow", "var(--shadow-card)");
  const hoverShadow = await probeStyle(
    page,
    "box-shadow",
    "var(--shadow-card-hover)",
  );

  const countBox = async () => {
    const box = (await count.boundingBox())!;
    return { x: box.x, width: box.width };
  };
  const restCount = await countBox();
  expect(await card.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(
    restingBorder,
  );

  // Tier 2: direct card hover keeps the stronger border/shadow, accent title
  // and nudged arrow.
  const descBox = (await card.locator(".category-description").boundingBox())!;
  await page.mouse.move(descBox.x + 10, descBox.y + 10);
  await settle(page);
  expect(
    await card.evaluate((el) => getComputedStyle(el).borderTopColor),
  ).not.toBe(restingBorder);
  expect(await card.evaluate((el) => getComputedStyle(el).boxShadow)).toBe(
    hoverShadow,
  );
  expect(await titleLink.evaluate((el) => getComputedStyle(el).color)).toBe(
    accent,
  );

  // Tier 3: moving directly onto a child link never drops the card back to
  // its flat resting border while calming title, arrow and highlighting pill.
  await child.hover();
  await settle(page);
  expect(await card.evaluate((el) => el.matches(":hover"))).toBe(true);
  const childHoverCard = await card.evaluate((el) => ({
    border: getComputedStyle(el).borderTopColor,
    shadow: getComputedStyle(el).boxShadow,
  }));
  expect(childHoverCard.border).toBe(softenedBorder);
  expect(childHoverCard.border).not.toBe(restingBorder);
  expect(childHoverCard.shadow).toBe(restingShadow);
  expect(childHoverCard.shadow).not.toBe("none");
  expect(await titleLink.evaluate((el) => getComputedStyle(el).color)).toBe(ink);
  expect(Math.abs((await transformOf(arrow)).e)).toBeLessThan(0.1);

  const childHoverStyle = await child.evaluate((el) => {
    const css = getComputedStyle(el);
    return {
      bg: css.backgroundColor,
      color: css.color,
      radius: parseFloat(css.borderTopLeftRadius),
    };
  });
  expect(childHoverStyle.bg).toBe(pillBg);
  expect(childHoverStyle.bg).not.toBe("rgba(0, 0, 0, 0)");
  expect(childHoverStyle.color).toBe(accent);
  expect(childHoverStyle.radius).toBeGreaterThan(0);

  const hoverCount = await countBox();
  expect(Math.abs(hoverCount.x - restCount.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(hoverCount.width - restCount.width)).toBeLessThanOrEqual(1);
  await expect(count).toHaveCSS("font-variant-numeric", "tabular-nums");
  await expect(count).toHaveCSS("font-weight", "400");

  // Keyboard :focus-visible mirrors the child pill and softened parent cue.
  await page.mouse.move(2, 2);
  await settle(page);
  await child.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(child).toBeFocused();
  expect(await child.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
  await settle(page);
  const childFocusCard = await card.evaluate((el) => ({
    border: getComputedStyle(el).borderTopColor,
    shadow: getComputedStyle(el).boxShadow,
  }));
  expect(childFocusCard.border).toBe(softenedBorder);
  expect(childFocusCard.border).not.toBe(restingBorder);
  expect(childFocusCard.shadow).not.toBe("none");
  expect(await titleLink.evaluate((el) => getComputedStyle(el).color)).toBe(ink);
  await expect(child).toHaveCSS("background-color", pillBg);
  await expect(child).toHaveCSS("color", accent);
  const focusCount = await countBox();
  expect(Math.abs(focusCount.x - restCount.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(focusCount.width - restCount.width)).toBeLessThanOrEqual(1);
  await fits(page);
});

test("topics mobile 320 and 390px hold overflow and child focus under touch and fine pointers", async ({
  page,
  browser,
}) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const theme of ["light", "dark"] as const) {
      await prepare(page, { locale: "en", theme });
      await page.goto("/topics/");
      await fits(page);

      const geometry = await page.evaluate(() => {
        const viewportWidth = document.documentElement.clientWidth;
        return Array.from(
          document.querySelectorAll<HTMLElement>(".category-card"),
        ).map((card) => {
          const cardRect = card.getBoundingClientRect();
          const childRights = Array.from(
            card.querySelectorAll<HTMLElement>(".category-children a"),
          ).map((link) => link.getBoundingClientRect().right);
          return {
            left: cardRect.left,
            right: cardRect.right,
            maxChildRight: Math.max(0, ...childRights),
            viewportWidth,
          };
        });
      });
      for (const item of geometry) {
        expect(item.left).toBeGreaterThanOrEqual(-0.5);
        expect(item.right).toBeLessThanOrEqual(item.viewportWidth + 0.5);
        expect(item.maxChildRight).toBeLessThanOrEqual(item.right + 0.5);
      }

      // Keyboard child focus keeps the softened card border and fits 320/390px.
      const child = page
        .locator('.category-card[data-category="machine-learning"] .category-children a')
        .first();
      await child.focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      await expect(child).toBeFocused();
      expect(await child.evaluate((el) => el.matches(":focus-visible"))).toBe(
        true,
      );
      await settle(page);
      const focusCheck = await child.evaluate((link) => {
        const card = link.closest<HTMLElement>(".category-card")!;
        const probe = document.createElement("span");
        probe.style.color =
          "color-mix(in srgb, var(--accent) 22%, var(--border-control))";
        document.body.append(probe);
        const softened = getComputedStyle(probe).color;
        probe.remove();
        return {
          border: getComputedStyle(card).borderTopColor,
          softened,
          pillBg: getComputedStyle(link).backgroundColor,
        };
      });
      expect(focusCheck.border).toBe(focusCheck.softened);
      expect(focusCheck.pillBg).not.toBe("rgba(0, 0, 0, 0)");
      await fits(page);
    }

    // Coarse pointer / touch context: hover rules are inert and focus still
    // paints the pill without hover stickiness.
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    try {
      const touchPage = await context.newPage();
      await touchPage.goto("/topics/");
      const coarse = await touchPage.evaluate(() =>
        matchMedia("(hover: none), (pointer: coarse)").matches,
      );
      expect(coarse).toBe(true);
      const touchChild = touchPage
        .locator(".category-children a")
        .first();
      await touchChild.evaluate((el) => el.focus());
      await expect(touchChild).toHaveCSS("color", await tokenColor(touchPage, "accent"));
      await fits(touchPage);
    } finally {
      await context.close();
    }
  }
});

test("archive timeline rail stays inside the viewport with 44px links at 320 and 390px", async ({
  page,
}) => {
  await prepare(page, { locale: "en", theme: "light" });

  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/archive/");
    await fits(page);
    const mono = await probeStyle(page, "font-family", "var(--mono)");

    const lists = page.locator(".archive-rows");
    await expect(lists).toHaveCount(2);
    for (const list of await lists.all()) {
      const rail = await list.evaluate((element) => {
        const css = getComputedStyle(element);
        return {
          inlineWidth: css.borderInlineStartWidth,
          leftWidth: css.borderLeftWidth,
          inlineStyle: css.borderInlineStartStyle,
          leftStyle: css.borderLeftStyle,
        };
      });
      expect(
        rail.inlineWidth === "1px" || rail.leftWidth === "1px",
        `${width}px rail width ${JSON.stringify(rail)}`,
      ).toBe(true);
      expect(rail.inlineStyle === "solid" || rail.leftStyle === "solid").toBe(
        true,
      );
    }

    const links = page.locator(".archive-row a");
    await expect(links).toHaveCount(4);
    for (const link of await links.all())
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    // Each row dot sits centered on the rail and never protrudes past the
    // phone viewport.
    const geometry = await page.evaluate(() => {
      return Array.from(
        document.querySelectorAll<HTMLElement>(".archive-rows"),
      ).flatMap((list) => {
        const listBox = list.getBoundingClientRect();
        return Array.from(
          list.querySelectorAll<HTMLElement>(".archive-row"),
        ).map((row) => {
          const rowBox = row.getBoundingClientRect();
          const before = getComputedStyle(row, "::before");
          const leftRaw =
            before.left && before.left !== "auto"
              ? before.left
              : before.getPropertyValue("inset-inline-start");
          const left = parseFloat(leftRaw);
          const width = parseFloat(before.width);
          const height = parseFloat(before.height);
          const match = before.transform.match(/^matrix\(([^)]+)\)$/);
          const matrix = match ? match[1].split(",").map(Number) : [];
          const tx = matrix.length === 6 ? matrix[4] : 0;
          const marginLeft = parseFloat(before.marginLeft) || 0;
          const dotLeft = rowBox.left + left + tx + marginLeft;
          return {
            content: before.content,
            display: before.display,
            listLeft: listBox.left,
            railCenter: listBox.left + 0.5,
            dotLeft,
            dotRight: dotLeft + width,
            dotCenter: dotLeft + width / 2,
            width,
            height,
          };
        });
      });
    });
    expect(geometry.length).toBe(4);
    for (const dot of geometry) {
      expect(dot.content, "timeline dot exists").not.toBe("none");
      expect(dot.display).not.toBe("none");
      expect(dot.width).toBeGreaterThan(0);
      expect(dot.height).toBeGreaterThan(0);
      expect(dot.dotLeft, `${width}px dot inside viewport`).toBeGreaterThanOrEqual(
        -0.5,
      );
      expect(
        Math.abs(dot.dotCenter - dot.railCenter),
        `${width}px dot centered on rail`,
      ).toBeLessThanOrEqual(1.5);
    }

    const badges = page.locator(".archive-year-meta");
    await expect(badges).toHaveCount(2);
    for (const badge of await badges.all()) {
      const badgeFonts = await badge.evaluate((element) => {
        const count = element.querySelector<HTMLElement>(".archive-year-count");
        return [
          getComputedStyle(element).fontFamily,
          count ? getComputedStyle(count).fontFamily : null,
        ];
      });
      expect(badgeFonts, `${width}px year badge uses the mono face`).toContain(
        mono,
      );
    }
  }

  // Pill jump links keep the 44px target as well.
  const jumps = page.locator(".archive-jumps a");
  await expect(jumps).toHaveCount(2);
  for (const jump of await jumps.all())
    expect((await jump.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await fits(page);
});

test("archive row metadata opens the article inside an expanded year", async ({ page }) => {
  await page.goto("/archive/");
  const row = page.locator("details.archive-year[open] .archive-row").first();
  const href = await row.locator(".archive-row-title a").getAttribute("href");
  await row.locator(".archive-row-meta").click();
  await expect(page).toHaveURL(href!);
});

test("archive print opens every year and restores the exact prior collapse state", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page, { locale: "en", theme: "light" });
  await page.goto("/archive/");
  const years = page.locator("details.archive-year");
  await expect(years).toHaveCount(2);
  await expect(years.nth(1)).toHaveJSProperty("open", true);

  await years.nth(1).locator("summary").click();
  await expect(years.nth(1)).toHaveJSProperty("open", false);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(years.nth(0)).toHaveJSProperty("open", true);
  await expect(years.nth(1)).toHaveJSProperty("open", true);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".archive-jumps")).toBeHidden();
  await expect(page.locator(".archive-row").last()).toBeVisible();
  expect(
    await page
      .locator(".archive-row")
      .first()
      .evaluate((element) => getComputedStyle(element).breakInside),
  ).toBe("avoid");
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await page.emulateMedia({ media: "screen" });
  await expect(years.nth(0)).toHaveJSProperty("open", true);
  await expect(years.nth(1)).toHaveJSProperty("open", false);
});

test("editorial 404 returns a 404 status with three 44px actions and bilingual labels", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page, { locale: "en", theme: "light" });
  const response = await page.goto(missing);
  expect(response?.status()).toBe(404);

  await expect(page.locator("h1")).toHaveText("Page not found");
  await expect(page.locator(".collection-header")).toHaveCount(0);
  const plate = page.locator(".missing-plate");
  await expect(plate).toHaveCount(1);
  await expect(plate).toHaveCSS(
    "background-color",
    await tokenBackground(page, "surface-elevated"),
  );

  // The 404 index rule uses the mono face.
  const mono = await probeStyle(page, "font-family", "var(--mono)");
  const indexFont = await plate.evaluate((element) => {
    const candidates = [
      element,
      ...Array.from(element.querySelectorAll<HTMLElement>("*")),
    ];
    const hit = candidates.find((node) => node.textContent?.trim() === "404");
    return hit ? getComputedStyle(hit).fontFamily : null;
  });
  expect(indexFont, "404 index uses the mono face").toBe(mono);

  const lead = page.locator(".missing-lead");
  await expect(lead).toHaveCount(1);
  const leadEn = (await lead.innerText()).trim();
  expect(leadEn.length).toBeGreaterThan(0);

  const actions = page.locator(".missing-actions .missing-btn");
  await expect(actions).toHaveCount(3);
  for (const action of await actions.all())
    expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  const home = page.locator('.missing-actions a[href="/"]');
  await expect(home).toHaveCount(1);
  await expect(home).toBeVisible();
  await expect(home).toContainText("Return home");
  const browse = page.locator('.missing-actions a[href="/articles/"]');
  await expect(browse).toHaveCount(1);
  await expect(browse).toContainText("Browse articles →");
  const search = page.locator("#missing-search");
  await expect(search).toHaveCount(1);
  await expect(search).toHaveAttribute("data-open-search", "");
  await expect(search).toHaveAttribute("aria-haspopup", "dialog");
  await expect(search).toHaveAttribute("data-pagefind-ignore", "");
  await expect(search).toHaveAccessibleName(/.+/);
  const searchEn = (await search.innerText()).trim();

  // Print hides the action row but keeps the plate.
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".missing-actions")).toBeHidden();
  await expect(plate).toBeVisible();
  await page.emulateMedia({ media: null });

  // ZH labels resolve from the paired copy without inventing new text.
  await switchLanguage(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(page.locator("h1")).toHaveText("页面未找到");
  const leadZh = (await lead.innerText()).trim();
  expect(leadZh).not.toBe(leadEn);
  expect(leadZh.length).toBeGreaterThan(0);
  await expect(browse).toContainText("浏览文章 →");
  const homeZh = (await home.locator("[data-zh]").first().getAttribute("data-zh"))!;
  expect(homeZh.length).toBeGreaterThan(0);
  await expect(home).toContainText(homeZh);
  const searchZh = (await search.locator("[data-zh]").first().getAttribute("data-zh"))!;
  expect(searchZh.length).toBeGreaterThan(0);
  expect(searchZh).not.toBe(searchEn);
  await expect(search).toContainText(searchZh);

  await home.click();
  await expect(page).toHaveURL("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await fits(page);
});

test("missing search opens the palette and Escape returns focus to the invoker while Cmd+K stays on #open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page, { locale: "en", theme: "light" });
  await page.goto(missing);
  const dialog = page.locator("#site-search");
  const search = page.locator("#missing-search");
  await expect(dialog).toBeHidden();

  await search.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("searchbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(search).toBeFocused();

  await page.keyboard.press("ControlOrMeta+k");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("searchbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.locator("#open")).toBeFocused();
});

for (const width of widths) {
  test(`collection and personal pages sweep cleanly at ${width}px across themes, locales and fontScale 1.3`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
    for (const locale of ["en", "zh-CN"] as const) {
      for (const theme of ["light", "dark"] as const) {
        await prepare(page, { locale, theme, fontScale: 1.3 });
        for (const route of matrixRoutes) {
          await page.goto(route);
          await expect(page.locator("html")).toHaveAttribute("lang", locale);
          await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            theme,
          );
          expect(
            await page.evaluate(() =>
              getComputedStyle(document.documentElement)
                .getPropertyValue("--font-scale")
                .trim(),
            ),
            `${width}px fontScale preference applied`,
          ).toBe("1.3");
          await fits(page);
          await expectNoAxeViolations(
            page,
            `${width}px ${locale} ${theme} fontScale=1.3 axe on ${route}`,
          );
        }
      }
    }
  });
}
