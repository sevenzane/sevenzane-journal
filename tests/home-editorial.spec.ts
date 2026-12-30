import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Locator, type Page } from "@playwright/test";

// F10 home editorial: masthead colophon, plate layout, wireframe choreography
// and the surface tiers they rest on. Track A owns the page, the styles and
// this suite; Track B owns the two illustration components it exercises.
const DEV_ORIGIN = "http://127.0.0.1:4438";
const article = "/articles/reliable-agents/";
const category = "/topics/categories/ai-agents/";
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] as const;
const widths = [320, 390, 931, 1280, 1440, 1728] as const;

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

async function chooseTheme(page: Page, theme: "light" | "dark") {
  await page.locator("#theme").click();
  await page
    .locator(`#theme-options [role="option"][data-value="${theme}"]`)
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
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

type Preferences = {
  locale: "en" | "zh-CN";
  theme: "light" | "dark";
  fontScale?: number;
  home?: { width: string; measure: number };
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
        layouts: { home: prefs.home ?? { width: "medium", measure: 1240 } },
      }),
    );
  }, preferences);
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

async function clickCenter(page: Page, locator: Locator) {
  const box = (await locator.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function transformScale(locator: Locator) {
  return locator.evaluate((element) => {
    const value = getComputedStyle(element).transform;
    if (value === "none") return 1;
    const match = value.match(/^matrix\(([^)]+)\)$/);
    return match ? Number(match[1].split(",")[0]) : Number.NaN;
  });
}

test("home masthead keeps one paragraph and a bilingual colophon", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const intro = page.locator("header.intro");
  await expect(intro).toHaveCount(1);
  // Exactly one paragraph: the colophon must never become prose.
  await expect(intro.locator("p")).toHaveCount(1);
  await expect(intro.locator("p")).toHaveText(
    "A personal journal of technology, research, ideas, and interactive learning.",
  );
  await expect(intro.locator("h1")).toHaveText("Sevenzane Journal.");

  const colophon = intro.locator(".intro-colophon");
  await expect(colophon).toHaveAttribute("data-pagefind-ignore", "");
  await expect(colophon.locator("p, h1, h2, h3, h4, h5, h6")).toHaveCount(0);
  await expect(colophon.locator(".colophon-item")).toHaveText([
    "4 articles",
    "3 topics",
    "1 series",
    "Updated Dec 19, 2026",
  ]);
  await expect(colophon.locator("time.colophon-updated")).toHaveAttribute(
    "datetime",
    "2026-12-19T00:00:00.000Z",
  );
  await expect(colophon.locator(".colophon-item time")).toHaveCount(0);

  // Drafts stay out of the masthead facts.
  await expect(page.locator("small.draft")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("Speculative Decoding");

  await switchLanguage(page);
  await expect(intro.locator("p")).toHaveText(
    "一本关于技术、研究、思想与交互式学习的个人期刊。",
  );
  await expect(colophon.locator(".colophon-item")).toHaveText([
    "4 篇文章",
    "3 个主题",
    "1 个系列",
    "更新于 2026年12月19日",
  ]);
  await fits(page);
});

test("feature plate supports text selection, article navigation and independent taxonomy links", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const feature = page.locator(".feature");
  await expect(feature.locator("h2 a")).toHaveAttribute("href", article);
  const cta = feature.locator(".feature-cta");
  await expect(cta).toHaveText("Read article");
  await expect(cta).toHaveAttribute("aria-hidden", "true");
  await expect(cta).toHaveAttribute("data-pagefind-ignore", "");
  await expect(cta.locator("svg")).toHaveCSS("width", "16px");
  await expect(feature.locator(".feature-footer .meta")).toHaveCount(1);

  const description = feature.locator(".feature-text > p");
  await description.hover();
  await settle(page);
  const box = (await description.boundingBox())!;
  await page.mouse.move(box.x + 3, box.y + 14);
  await page.mouse.down();
  await expect(feature).toHaveAttribute("data-card-pressed", "true");
  await page.mouse.move(box.x + 120, box.y + 14, { steps: 10 });
  await expect(feature).not.toHaveAttribute("data-card-pressed");
  await page.mouse.up();
  await settle(page);
  await expect(page).toHaveURL("/");
  const selected = await page.evaluate(() => window.getSelection()!.toString().trim());
  expect(selected.length).toBeGreaterThan(0);
  await expect(description).toContainText(selected);

  // Even a drag back to the starting point must suppress the headline click.
  const headline = feature.locator("h2 a");
  await headline.hover({ position: { x: 10, y: 16 } });
  await page.mouse.down();
  await expect(feature).not.toHaveAttribute("data-card-pressed");
  await headline.hover({ position: { x: 80, y: 16 } });
  await headline.hover({ position: { x: 10, y: 16 } });
  await page.mouse.up();
  await settle(page);
  await expect(page).toHaveURL("/");

  // The decorative CTA uses the same destination as the headline.
  await clickCenter(page, cta);
  await expect(page).toHaveURL(new RegExp(article + "$"));

  await page.goto("/");
  await clickCenter(page, page.locator(".feature .illustration"));
  await expect(page).toHaveURL(new RegExp(article + "$"));

  await page.goto("/");
  await page.locator(".feature .meta a").first().click();
  await expect(page).toHaveURL(new RegExp(category + "$"));
});

test("agent wireframe rests identically in both themes and wakes on hover, focus and reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const feature = page.locator(".feature");
  const illustration = feature.locator(".illustration");
  await expect(illustration).toHaveAttribute("data-illustration", "agents");
  await expect(illustration.locator(".wire-grid")).toHaveCount(1);
  await expect(illustration.locator(".wire-edges")).toHaveCount(1);
  await expect(illustration.locator(".wire-signals")).toHaveCount(1);
  await expect(illustration.locator(".wire-signal")).toHaveCount(4);
  await expect(illustration.locator(".wire-hub-ring")).toHaveCount(1);
  await expect(illustration.locator(".wire-hub-core")).toHaveCount(1);
  await expect(illustration.locator(".wire-tool")).toHaveCount(4);
  await expect(illustration.locator(".wire-ports")).toHaveCount(1);
  for (const signal of await illustration.locator(".wire-signal").all())
    await expect(signal).toHaveAttribute("pathLength", "100");

  const geometry = () =>
    illustration.locator("svg *").evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();
        return [box.x, box.y, box.width, box.height];
      }),
    );
  const ring = illustration.locator(".wire-hub-ring");
  const signal = illustration.locator(".wire-signal").first();
  const dashOffset = () =>
    signal.evaluate((element) =>
      parseFloat(getComputedStyle(element).strokeDashoffset),
    );
  const signalOpacity = () =>
    signal.evaluate((element) => parseFloat(getComputedStyle(element).opacity));

  // Rest geometry must not depend on the theme.
  await settle(page);
  const light = await geometry();
  await chooseTheme(page, "dark");
  await settle(page);
  const dark = await geometry();
  expect(dark).toHaveLength(light.length);
  for (const [index, box] of light.entries())
    for (const [axis, value] of box.entries())
      expect(
        Math.abs(dark[index][axis] - value),
        `rest ${index}/${axis} in dark`,
      ).toBeLessThanOrEqual(1);
  expect(await transformScale(ring)).toBeCloseTo(1, 2);
  expect(await dashOffset()).toBeCloseTo(100, 1);
  expect(await signalOpacity()).toBeCloseTo(0, 2);

  // Hover wakes the wireframe without moving the frame it lives in.
  const restIllustration = (await illustration.boundingBox())!;
  const restFeature = (await feature.boundingBox())!;
  await page.mouse.move(
    restIllustration.x + restIllustration.width / 2,
    restIllustration.y + restIllustration.height / 2,
  );
  await settle(page);
  const hoverIllustration = (await illustration.boundingBox())!;
  const hoverFeature = (await feature.boundingBox())!;
  expect(
    Math.abs(hoverIllustration.width - restIllustration.width),
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(hoverIllustration.height - restIllustration.height),
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(
      hoverIllustration.y -
        hoverFeature.y -
        (restIllustration.y - restFeature.y),
    ),
  ).toBeLessThanOrEqual(1);
  expect(await transformScale(ring)).toBeCloseTo(1.16, 2);
  expect(await dashOffset()).toBeCloseTo(0, 1);
  expect(await signalOpacity()).toBeCloseTo(1, 2);

  // Keyboard focus reaches the same active state, and the plate shows it.
  await page.mouse.move(4, 4);
  await settle(page);
  expect(await transformScale(ring)).toBeCloseTo(1, 2);
  await focusWithRing(page, ".feature h2 a");
  await settle(page);
  expect(await transformScale(ring)).toBeCloseTo(1.16, 2);
  expect(await dashOffset()).toBeCloseTo(0, 1);
  await expect(feature).toHaveCSS(
    "border-top-color",
    await tokenColor(page, "accent"),
  );
  expect(
    await feature.evaluate((element) => getComputedStyle(element).boxShadow),
  ).not.toBe("none");

  // Reduced motion keeps every transform static and the signal trace hidden.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.move(
    restIllustration.x + restIllustration.width / 2,
    restIllustration.y + restIllustration.height / 2,
  );
  await settle(page);
  expect(
    await ring.evaluate((element) => getComputedStyle(element).transform),
  ).toBe("none");
  expect(await dashOffset()).toBeCloseTo(100, 1);
  expect(await signalOpacity()).toBeCloseTo(0, 2);
  expect(
    await feature.evaluate((element) => getComputedStyle(element).transform),
  ).toBe("none");
  await page.mouse.move(4, 4);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await fits(page);
});

test("token wireframe and the secondary card hold their contract on the development server", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(DEV_ORIGIN + "/");
  const illustration = page.locator(".feature .illustration");
  await expect(illustration).toHaveAttribute("data-illustration", "tokens");
  await expect(illustration.locator(".wire-grid")).toHaveCount(1);
  await expect(illustration.locator(".wire-pipes")).toHaveCount(1);
  await expect(illustration.locator(".wire-pipe")).toHaveCount(5);
  await expect(illustration.locator(".wire-token")).toHaveCount(5);
  await expect(illustration.locator(".wire-kv-cached")).toHaveCount(1);
  await expect(illustration.locator(".wire-kv-verified")).toHaveCount(1);
  await expect(illustration.locator(".wire-kv-cell")).toHaveCount(5);
  await expect(
    illustration.locator('.wire-kv-cell[data-verified="true"]'),
  ).toHaveCount(2);
  await expect(illustration.locator(".wire-check")).toHaveCount(2);
  // Verified checkmarks stay readable at rest.
  expect(
    await illustration
      .locator(".wire-check")
      .first()
      .evaluate((element) => getComputedStyle(element).opacity),
  ).toBe("1");
  await expect(illustration.locator(".wire-kv-verified")).toHaveCSS(
    "stroke-width",
    "1.35px",
  );
  expect(
    await illustration
      .locator("text")
      .first()
      .evaluate((element) => getComputedStyle(element).fontFamily),
  ).toContain("ui-monospace");

  const card = page.locator(".feature-secondary article");
  await expect(card).toHaveCount(1);
  const desc = card.locator(".feature-secondary-desc");
  await expect(desc).toHaveCount(1);
  const descStyle = await desc.evaluate((element) => {
    const css = getComputedStyle(element);
    return {
      clamp: css.getPropertyValue("-webkit-line-clamp"),
      orient: css.getPropertyValue("-webkit-box-orient"),
      overflow: css.overflow,
      lineHeight: parseFloat(css.lineHeight),
      height: element.getBoundingClientRect().height,
    };
  });
  expect(descStyle.clamp).toBe("2");
  expect(descStyle.orient).toBe("vertical");
  expect(descStyle.overflow).toBe("hidden");
  expect(descStyle.height).toBeLessThanOrEqual(descStyle.lineHeight * 2 + 1);

  // One uniform hairline on every side: no side stripe.
  const borders = await card.evaluate((element) => {
    const css = getComputedStyle(element);
    return {
      widths: [
        css.borderTopWidth,
        css.borderRightWidth,
        css.borderBottomWidth,
        css.borderLeftWidth,
      ],
      leftStyle: css.borderLeftStyle,
    };
  });
  expect(borders.widths).toEqual(["1px", "1px", "1px", "1px"]);
  expect(borders.leftStyle).toBe("solid");

  // The two-line clamp really truncates once the card narrows.
  await page.setViewportSize({ width: 390, height: 844 });
  const clamped = await desc.evaluate((element) => ({
    height: element.getBoundingClientRect().height,
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    lineHeight: parseFloat(getComputedStyle(element).lineHeight),
  }));
  expect(clamped.height).toBeLessThanOrEqual(clamped.lineHeight * 2 + 1);
  expect(clamped.scrollHeight).toBeGreaterThan(clamped.clientHeight + 1);
  await page.setViewportSize({ width: 1440, height: 900 });

  // The corner opens the article while the category link has its own destination.
  const cardBox = (await card.boundingBox())!;
  await page.mouse.click(cardBox.x + 10, cardBox.y + 10);
  await expect(page).toHaveURL(new RegExp(article + "$"));

  await page.goto(DEV_ORIGIN + "/");
  await page.locator(".feature-secondary article .meta a").first().click();
  await expect(page).toHaveURL(new RegExp(category + "$"));
  await fits(page);
});

test("series loss surface keeps its pattern, mesh and three peaks", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/series/");
  const card = page.locator(".series-path-card[data-series-id='neural-optimization']");
  const art = card.locator(".series-path-art .illustration");
  await expect(art).toHaveAttribute("data-illustration", "surface");
  await expect(
    card.locator("pattern#series-neural-optimization-dots"),
  ).toHaveCount(1);
  await expect(art.locator(".surface-grid")).toHaveCount(1);
  await expect(art.locator(".surface-mesh")).toHaveCount(1);
  await expect(art.locator(".surface-peak")).toHaveCount(3);
  await expect(art.locator(".surface-drop")).toHaveCount(3);
  await expect(art.locator(".surface-ring")).toHaveCount(3);
  await expect(art.locator(".surface-dot")).toHaveCount(3);

  const ring = art.locator(".surface-ring").first();
  const meshOpacity = () =>
    art
      .locator(".surface-mesh")
      .evaluate((element) => parseFloat(getComputedStyle(element).opacity));
  await settle(page);
  expect(await transformScale(ring)).toBeCloseTo(1, 2);
  expect(await meshOpacity()).toBeCloseTo(0.68, 2);

  await focusWithRing(page, ".series-path-card h2 a");
  await settle(page);
  expect(await transformScale(ring)).toBeCloseTo(1.32, 2);
  expect(await meshOpacity()).toBeCloseTo(0.88, 2);
  await fits(page);
});

test("print drops the plate call to action and keeps every card whole", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".feature-cta")).toBeHidden();
  for (const selector of [".feature", "main .topic"]) {
    expect(
      await page
        .locator(selector)
        .first()
        .evaluate((element) => getComputedStyle(element).breakInside),
      selector,
    ).toBe("avoid");
  }
  await page.goto(DEV_ORIGIN + "/");
  await page.emulateMedia({ media: "print" });
  expect(
    await page
      .locator(".feature-secondary article")
      .first()
      .evaluate((element) => getComputedStyle(element).breakInside),
  ).toBe("avoid");
  await page.emulateMedia({ media: null });
});

test("home plate switches columns cleanly at the 700px boundary", async ({
  page,
}) => {
  for (const width of [700, 701]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    const report = await page.evaluate(() => {
      const feature = document.querySelector<HTMLElement>(".feature")!;
      const text = feature.querySelector<HTMLElement>(".feature-text")!;
      const illustration = feature.querySelector<HTMLElement>(".illustration")!;
      const a = text.getBoundingClientRect();
      const b = illustration.getBoundingClientRect();
      return {
        columns: getComputedStyle(feature)
          .gridTemplateColumns.split(" ")
          .filter(Boolean).length,
        overlap: !(
          a.right <= b.left ||
          b.right <= a.left ||
          a.bottom <= b.top ||
          b.bottom <= a.top
        ),
        textClipped: text.scrollWidth > text.clientWidth + 1,
        illustrationClipped: illustration.scrollWidth > illustration.clientWidth + 1,
        featureClipped: feature.scrollWidth > feature.clientWidth + 1,
      };
    });
    expect(report.columns, `${width}px column count`).toBe(
      width === 700 ? 1 : 2,
    );
    expect(report.overlap, `${width}px overlap`).toBe(false);
    expect(report.textClipped, `${width}px text clipped`).toBe(false);
    expect(report.illustrationClipped, `${width}px illustration clipped`).toBe(
      false,
    );
    expect(report.featureClipped, `${width}px plate clipped`).toBe(false);
    await fits(page);
  }
});

test("home scope honours the 720px custom floor and every preset", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const presets = [
    ["custom", 720],
    ["narrow", 960],
    ["medium", 1240],
    ["wide", 1480],
    ["full", 1600],
  ] as const;
  for (const [width, measure] of presets) {
    await prepare(page, { locale: "en", theme: "light", home: { width, measure } });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-width", width);
    const main = page.locator("main.wrap");
    const rendered = await main.evaluate((element) =>
      Math.round(element.getBoundingClientRect().width),
    );
    expect(rendered, `${width} stays inside its measure`).toBeLessThanOrEqual(
      measure,
    );
    expect(rendered, `${width} renders a column`).toBeGreaterThan(600);
    const overlap = await page.evaluate(() => {
      const text = document
        .querySelector<HTMLElement>(".feature-text")!
        .getBoundingClientRect();
      const illustration = document
        .querySelector<HTMLElement>(".feature .illustration")!
        .getBoundingClientRect();
      return !(
        text.right <= illustration.left ||
        illustration.right <= text.left ||
        text.bottom <= illustration.top ||
        illustration.bottom <= text.top
      );
    });
    expect(overlap, `${width} plate overlap`).toBe(false);
    await fits(page);
    if (width === "custom")
      await expectNoAxeViolations(page, "home at the 720px scope floor");
  }
});

test("home rows and topic rows use fading ::after dividers without framing washes", async ({
  page,
}) => {
  const selectorRows = 'main[data-layout="home"] .row';
  const selectorTopics = 'main[data-layout="home"] .topic';

  for (const theme of ["light", "dark"] as const) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepare(page, { locale: "en", theme });
    await page.goto("/");
    await page.mouse.move(2, 2);
    await settle(page);

    const rows = page.locator(selectorRows);
    const topics = page.locator(selectorTopics);
    expect((await rows.count())).toBeGreaterThanOrEqual(2);
    expect((await topics.count())).toBeGreaterThanOrEqual(2);
    const latestRows = page.locator("main[data-layout='home'] .columns section .row");
    expect(await latestRows.count()).toBeGreaterThanOrEqual(3);

    const dividerState = async (locator: Locator) =>
      locator.evaluate((element) => {
        const after = getComputedStyle(element, "::after");
        return {
          borderBottom: getComputedStyle(element).borderBottomWidth,
          position: getComputedStyle(element).position,
          content: after.content,
          height: after.height,
          insetLeft: after.left,
          insetRight: after.right,
          pointerEvents: after.pointerEvents,
          opacity: after.opacity,
          bg: after.backgroundColor,
        };
      });

    const subtle = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--border-subtle)";
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    });

    for (const [items, label] of [
      [rows, "row"],
      [topics, "topic"],
    ] as const) {
      const total = await items.count();
      for (let i = 0; i < total; i++) {
        const state = await dividerState(items.nth(i));
        expect(state.borderBottom, `${label} ${i} static border`).toBe("0px");
        expect(state.position).toBe("relative");
        const isLastChild = await items
          .nth(i)
          .evaluate((el) => el.matches(":last-child"));
        if (!isLastChild) {
          expect(state.content, `${label} ${i} ::after`).not.toBe("none");
          expect(state.height, `${label} ${i} divider height`).toBe("1px");
          expect(state.insetLeft).toBe("0px");
          expect(state.insetRight).toBe("0px");
          expect(state.pointerEvents).toBe("none");
          expect(state.opacity).toBe("1");
          expect(state.bg).toBe(subtle);
        } else {
          expect(state.content, `${label} last-child has no divider`).toBe(
            "none",
          );
        }
      }
    }

    // Hovering a middle row hides its own divider and the preceding row's
    // divider while keeping the wash active and neighbouring dividers intact.
    const middleRow = latestRows.nth(1);
    await middleRow.scrollIntoViewIfNeeded();
    const rowTarget = middleRow.locator("p").first();
    const targetBox = (await rowTarget.boundingBox())!;
    await page.mouse.move(targetBox.x + 8, targetBox.y + 6);
    await settle(page);
    expect(await dividerState(latestRows.nth(1)).then((s) => s.opacity)).toBe("0");
    expect(await dividerState(latestRows.nth(0)).then((s) => s.opacity)).toBe("0");
    expect(await dividerState(latestRows.nth(2)).then((s) => s.opacity)).toBe("1");
    expect(
      await middleRow.evaluate(
        (el) => getComputedStyle(el, "::before").opacity,
      ),
    ).toBe("1");

    await page.mouse.move(2, 2);
    await settle(page);
    expect(await dividerState(latestRows.nth(1)).then((s) => s.opacity)).toBe("1");
    expect(await dividerState(latestRows.nth(0)).then((s) => s.opacity)).toBe("1");

    // Focus-within on a row hides both adjacent dividers.
    await middleRow.locator("h3 a").focus();
    await settle(page);
    expect(await dividerState(latestRows.nth(1)).then((s) => s.opacity)).toBe("0");
    expect(await dividerState(latestRows.nth(0)).then((s) => s.opacity)).toBe("0");

    // Desktop press keeps single-wash contract and still hides both dividers.
    await middleRow.scrollIntoViewIfNeeded();
    const pressBox = (await rowTarget.boundingBox())!;
    await page.mouse.move(pressBox.x + 8, pressBox.y + 6);
    await page.mouse.down();
    await expect(middleRow).toHaveAttribute("data-card-pressed", "true");
    await expect
      .poll(async () => ({
        bg: await middleRow.evaluate((el) => getComputedStyle(el).backgroundColor),
        beforeOpacity: await middleRow.evaluate(
          (el) => getComputedStyle(el, "::before").opacity,
        ),
        ownDivider: await dividerState(latestRows.nth(1)).then((s) => s.opacity),
        prevDivider: await dividerState(latestRows.nth(0)).then((s) => s.opacity),
      }))
      .toEqual({
        bg: "rgba(0, 0, 0, 0)",
        beforeOpacity: "1",
        ownDivider: "0",
        prevDivider: "0",
      });
    await page.mouse.move(2, 2);
    await page.mouse.up();
    await settle(page);

    // Topic links hide their own and preceding dividers on hover and on
    // keyboard :focus-visible.
    await topics.nth(1).hover();
    await settle(page);
    expect(await dividerState(topics.nth(1)).then((s) => s.opacity)).toBe("0");
    expect(await dividerState(topics.nth(0)).then((s) => s.opacity)).toBe("0");
    await page.mouse.move(2, 2);
    await settle(page);

    await topics.nth(1).focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(topics.nth(1)).toBeFocused();
    expect(
      await topics.nth(1).evaluate((el) => el.matches(":focus-visible")),
    ).toBe(true);
    await settle(page);
    expect(await dividerState(topics.nth(1)).then((s) => s.opacity)).toBe("0");
    expect(await dividerState(topics.nth(0)).then((s) => s.opacity)).toBe("0");
    await fits(page);
  }

  // Strict zero horizontal overflow across every required width and theme.
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
    for (const locale of ["en", "zh-CN"] as const) {
      for (const theme of ["light", "dark"] as const) {
        await prepare(page, { locale, theme });
        await page.goto("/");
        await fits(page);
        const dividerExtents = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const items = Array.from(
            document.querySelectorAll<HTMLElement>(
              'main[data-layout="home"] .row, main[data-layout="home"] .topic',
            ),
          );
          return items.map((item) => {
            const rect = item.getBoundingClientRect();
            return { left: rect.left, right: rect.right, vw };
          });
        });
        for (const box of dividerExtents) {
          expect(box.left).toBeGreaterThanOrEqual(-0.5);
          expect(box.right).toBeLessThanOrEqual(box.vw + 0.5);
        }
      }
    }
  }
});

for (const width of widths) {
  test(`home editorial holds at ${width}px in both locales and themes`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
    for (const locale of ["en", "zh-CN"] as const) {
      for (const theme of ["light", "dark"] as const) {
        await prepare(page, { locale, theme });
        await page.goto("/");
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(page.locator("header.intro p")).toHaveCount(1);
        await expect(page.locator("main .topic svg")).toHaveCount(3);
        await fits(page);
        await expectNoAxeViolations(
          page,
          `${width}px ${locale} ${theme} at the default font scale`,
        );
      }
    }
  });

  test(`home editorial holds at ${width}px at the largest font scale`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
    for (const locale of ["en", "zh-CN"] as const) {
      for (const theme of ["light", "dark"] as const) {
        await prepare(page, { locale, theme, fontScale: 1.3 });
        await page.goto("/");
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await fits(page);
        await expectNoAxeViolations(
          page,
          `${width}px ${locale} ${theme} at fontScale 1.3`,
        );
      }
    }
  });
}
