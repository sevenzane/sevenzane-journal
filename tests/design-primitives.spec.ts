import { test as base, expect, type Page } from "@playwright/test";

const gradient = "/articles/gradient-descent/";
const mobile = (page: Page) => page.viewportSize()!.width < 930;
const sortOptions = [
  "Newest first",
  "Oldest first",
  "Recently updated",
  "Shortest reading time",
];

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

async function chooseTheme(page: Page, theme: "light" | "dark") {
  await page.locator("#theme").click();
  await page
    .locator(
      `#theme-options [role="option"][data-value="${theme}"]`,
    )
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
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

async function motionDurations(page: Page) {
  return page.evaluate(() => {
    const tokens = [
      "--dur-press",
      "--dur-fast",
      "--dur-base",
      "--dur-slow",
      "--dur-panel",
    ];
    const root = getComputedStyle(document.documentElement);
    return tokens.map((token) => {
      const value = root.getPropertyValue(token).trim();
      const amount = parseFloat(value);
      return value.endsWith("ms") ? amount : amount * 1000;
    });
  });
}

async function resolvedTokens(page: Page) {
  return page.evaluate(() => {
    const read = (setup: (el: HTMLElement) => void, property: string) => {
      const el = document.createElement("span");
      el.style.position = "absolute";
      el.style.visibility = "hidden";
      setup(el);
      document.body.append(el);
      const value = getComputedStyle(el).getPropertyValue(property).trim();
      el.remove();
      return value;
    };
    const color = (token: string) =>
      read((el) => el.style.setProperty("color", `var(${token})`), "color");
    const background = (token: string) =>
      read(
        (el) => el.style.setProperty("background-color", `var(${token})`),
        "background-color",
      );
    const border = (token: string) =>
      read(
        (el) =>
          el.style.setProperty("border", `1px solid var(${token})`),
        "border-top-color",
      );
    const shadow = (token: string) =>
      read((el) => el.style.setProperty("box-shadow", `var(${token})`), "box-shadow");
    return {
      mono: read(
        (el) => el.style.setProperty("font-family", "var(--mono)"),
        "font-family",
      ),
      success: color("--status-success"),
      successBg: background("--status-success-bg"),
      successBorder: border("--status-success-border"),
      danger: color("--status-danger"),
      dangerBg: background("--status-danger-bg"),
      dangerBorder: border("--status-danger-border"),
      warning: color("--status-warning"),
      warningBg: background("--status-warning-bg"),
      warningBorder: border("--status-warning-border"),
      info: color("--status-info"),
      infoBg: background("--status-info-bg"),
      infoBorder: border("--status-info-border"),
      surfaceGlass: background("--surface-glass"),
      accentWash: background("--accent-wash"),
      borderHairline: border("--border-hairline"),
      focusRing: read(
        (el) => el.style.setProperty("outline", "2px solid var(--focus-ring)"),
        "outline-color",
      ),
      shadowCard: shadow("--shadow-card"),
      shadowCardHover: shadow("--shadow-card-hover"),
      shadowPopover: shadow("--shadow-popover"),
      shadowDialog: shadow("--shadow-dialog"),
    };
  });
}

async function keycapGeometry(page: Page, selector: string, container: string) {
  return page.evaluate(
    ({ selector, container }) => {
      const kbd = document.querySelector<HTMLElement>(selector);
      const host = kbd?.closest<HTMLElement>(container);
      if (!kbd || !host) throw new Error(`Missing ${selector} inside ${container}`);
      const box = kbd.getBoundingClientRect();
      const hostBox = host.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(kbd);
      const textRects = [...range.getClientRects()].filter(
        (rect) => rect.width > 0 && rect.height > 0,
      );
      return {
        box: {
          left: box.left,
          top: box.top,
          right: box.right,
          bottom: box.bottom,
        },
        host: {
          left: hostBox.left,
          top: hostBox.top,
          right: hostBox.right,
          bottom: hostBox.bottom,
        },
        textRects: textRects.map((rect) => ({
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
        })),
        scrollWidth: kbd.scrollWidth,
        clientWidth: kbd.clientWidth,
      };
    },
    { selector, container },
  );
}

function expectKeycapFits(
  geometry: Awaited<ReturnType<typeof keycapGeometry>>,
  label: string,
) {
  expect(geometry.textRects, `${label}: one line of text`).toHaveLength(1);
  const [text] = geometry.textRects;
  expect(text.left, `${label}: text inside keycap left`).toBeGreaterThanOrEqual(
    geometry.box.left - 0.5,
  );
  expect(text.right, `${label}: text inside keycap right`).toBeLessThanOrEqual(
    geometry.box.right + 0.5,
  );
  expect(geometry.box.left, `${label}: inside host left`).toBeGreaterThanOrEqual(
    geometry.host.left - 0.5,
  );
  expect(geometry.box.right, `${label}: inside host right`).toBeLessThanOrEqual(
    geometry.host.right + 0.5,
  );
  expect(geometry.box.top, `${label}: inside host top`).toBeGreaterThanOrEqual(
    geometry.host.top - 0.5,
  );
  expect(geometry.box.bottom, `${label}: inside host bottom`).toBeLessThanOrEqual(
    geometry.host.bottom + 0.5,
  );
  expect(
    geometry.scrollWidth,
    `${label}: keycap does not overflow its text`,
  ).toBeLessThanOrEqual(geometry.clientWidth + 1);
}

test("select triggers rest calm and keep hover and press neutral", async ({
  page,
}) => {
  await page.goto("/articles/");
  const trigger = page.locator("#article-sort");
  for (const theme of ["light", "dark"] as const) {
    await chooseTheme(page, theme);
    await expect(trigger).toHaveCSS(
      "background-color",
      await tokenColor(page, "surface-subtle"),
    );
    await expect(trigger).toHaveCSS(
      "border-top-color",
      await tokenColor(page, "border-subtle"),
    );
    await expect(trigger).toHaveCSS("border-top-width", "1px");
    await expect(trigger).toHaveCSS("border-radius", "8px");
    await expect(trigger).toHaveCSS("color", await tokenColor(page, "ink"));

    await trigger.hover();
    await expect(trigger).toHaveCSS(
      "background-color",
      await tokenColor(page, "surface-hover"),
    );
    await expect(trigger).toHaveCSS(
      "border-top-color",
      await tokenColor(page, "border-control"),
    );
    await expect(trigger).toHaveCSS("color", await tokenColor(page, "ink"));

    // Pressing is a transient cue, never the resting or selected look.
    await page.mouse.down();
    await expect(trigger).toHaveCSS(
      "color",
      await tokenColor(page, "accent-hover"),
    );
    await page.mouse.up();
    await page.keyboard.press("Escape");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await page.mouse.move(2, 2);
  }
  await fits(page);
});

test("sort menus open an elevated panel with a presentational header", async ({
  page,
}) => {
  await page.goto("/articles/");
  const trigger = page.locator("#article-sort");
  const panel = page.locator("#article-sort-options");
  const options = panel.getByRole("option");
  await trigger.click();
  await expect(panel).toBeVisible();
  const header = panel.locator(".select-header");
  await expect(header).toHaveAttribute("role", "presentation");
  await expect(header).toHaveText("Sort by");
  await expect(panel.locator(".select-header")).toHaveCount(1);
  // The header groups visually without joining the keyboard options.
  await expect(options).toHaveCount(4);
  await expect(options).toHaveText(sortOptions);
  await page.keyboard.press("Home");
  await expect(options.first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(options.last()).toBeFocused();
  expect(
    await panel.evaluate(
      (el) =>
        el.querySelector(".select-header")?.contains(document.activeElement) ??
        false,
    ),
  ).toBe(false);
  await expect(panel).toHaveCSS(
    "background-color",
    await tokenColor(page, "surface-elevated"),
  );
  await expect(panel).toHaveCSS(
    "border-top-color",
    await tokenColor(page, "border-subtle"),
  );
  await expect(panel).toHaveCSS("border-radius", "8px");
  expect(
    await panel.evaluate((el) => getComputedStyle(el).boxShadow !== "none"),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();

  await switchLanguage(page);
  await trigger.click();
  await expect(header).toHaveText("排序方式");
  await expect(options).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await fits(page);
});

test("keyboard focus stays crisp on the trigger and inside the panel", async ({
  page,
}) => {
  await page.goto("/articles/");
  const trigger = page.locator("#article-sort");
  const panel = page.locator("#article-sort-options");
  const options = panel.getByRole("option");
  const accent = await tokenColor(page, "accent");
  await page.locator(".keyword input").click();
  await page.keyboard.press("Tab");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveCSS("outline-style", "solid");
  await expect(trigger).toHaveCSS("outline-color", accent);
  await expect(trigger).toHaveCSS("outline-width", "2px");
  await expect(trigger).toHaveCSS("outline-offset", "2px");

  await page.keyboard.press("ArrowDown");
  await expect(panel).toBeVisible();
  const focused = options.first();
  await expect(focused).toBeFocused();
  await expect(focused).toHaveCSS("outline-style", "solid");
  await expect(focused).toHaveCSS("outline-color", accent);
  await expect(focused).toHaveCSS("outline-width", "2px");
  await expect(focused).toHaveCSS("outline-offset", "-2px");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test("option hover stays neutral while the selected option carries the accent", async ({
  page,
}) => {
  await page.goto("/articles/");
  const trigger = page.locator("#article-sort");
  const panel = page.locator("#article-sort-options");
  const options = panel.getByRole("option");
  for (const theme of ["light", "dark"] as const) {
    await chooseTheme(page, theme);
    await trigger.click();
    const selected = options.nth(0);
    const idle = options.nth(1);
    await expect(selected).toHaveAttribute("aria-selected", "true");
    await expect(selected).toHaveCSS(
      "background-color",
      await tokenColor(page, "surface-selected"),
    );
    await expect(selected).toHaveCSS(
      "color",
      await tokenColor(page, "accent"),
    );
    await expect(selected.locator(".select-check svg")).toBeVisible();
    await idle.hover();
    await expect(idle).toHaveCSS(
      "background-color",
      await tokenColor(page, "surface-hover"),
    );
    await expect(idle).toHaveCSS("color", await tokenColor(page, "ink"));
    await expect(idle).toHaveAttribute("aria-selected", "false");
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  }
});

test("tree sort keeps its sizing and the theme trigger stays borderless", async ({
  page,
}) => {
  await page.goto("/articles/");
  const sort = page.locator("#tree-sort");
  if (mobile(page)) {
    await page.locator("#sidebar-toggle").click();
    const close = page.locator("#tree-close");
    await expect(close).toBeVisible();
    const closeBox = (await close.boundingBox())!;
    expect(Math.min(closeBox.width, closeBox.height)).toBeGreaterThanOrEqual(44);
    await expect(sort).toHaveCSS("height", "44px");
    await page.keyboard.press("Escape");
    await expect(page.locator("#tree-drawer")).toBeHidden();
  } else {
    const collapse = page.locator("#tree-collapse");
    await expect(collapse).toBeVisible();
    const collapseBox = (await collapse.boundingBox())!;
    expect(Math.min(collapseBox.width, collapseBox.height)).toBeGreaterThanOrEqual(
      44,
    );
    await expect(sort).toHaveCSS("height", "36px");
  }
  const theme = page.locator("#theme");
  const style = await theme.evaluate((el) => {
    const css = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return {
      width: css.borderTopWidth,
      border: css.borderTopStyle,
      background: css.backgroundColor,
      min: Math.min(box.width, box.height),
    };
  });
  expect(style.width).toBe("0px");
  expect(style.border).toBe("none");
  expect(style.background).toBe("rgba(0, 0, 0, 0)");
  expect(style.min).toBe(44);
  await fits(page);
});

test("tree controls use three distinct glyphs", async ({ page }) => {
  await page.goto("/");
  const paths = await page.evaluate(() => {
    const pick = (id: string) =>
      document.querySelector(`#${id} svg path`)?.getAttribute("d");
    return {
      toggle: pick("sidebar-toggle"),
      collapse: pick("tree-collapse"),
      close: pick("tree-close"),
    };
  });
  expect(paths.toggle).toBeTruthy();
  expect(paths.collapse).toBeTruthy();
  expect(paths.close).toBeTruthy();
  expect(new Set([paths.toggle, paths.collapse, paths.close]).size).toBe(3);
});

test("tree controls keep matching tooltips and accessible names", async ({
  page,
}) => {
  await page.goto("/");
  const toggle = page.locator("#sidebar-toggle");
  const collapse = page.locator("#tree-collapse");
  await expect(toggle).toHaveAttribute("aria-label", "Toggle knowledge tree");
  await expect(toggle).toHaveAttribute("title", "Toggle knowledge tree");
  await expect(collapse).toHaveAttribute("aria-label", "Collapse knowledge tree");
  await expect(collapse).toHaveAttribute("title", "Collapse knowledge tree");
  await switchLanguage(page);
  await expect(toggle).toHaveAttribute("aria-label", "展开或收起知识目录");
  await expect(toggle).toHaveAttribute("title", "展开或收起知识目录");
  await expect(collapse).toHaveAttribute("aria-label", "收起知识目录");
  await expect(collapse).toHaveAttribute("title", "收起知识目录");
  await switchLanguage(page);
  await fits(page);
});

test("header controls keep 44px targets across the four breakpoints", async ({
  page,
}) => {
  for (const width of [1280, 931, 405, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto("/");
    const header = page.locator(".mast .wrap");
    expect(
      await header.evaluate((el) => el.scrollWidth <= el.clientWidth),
      `${width}px header overflow`,
    ).toBe(true);
    expect(
      await header.locator(":scope > :visible").evaluateAll((elements) =>
        elements.every((el) => {
          const box = el.getBoundingClientRect();
          return box.width >= 44 && box.height >= 44;
        }),
      ),
      `${width}px header targets`,
    ).toBe(true);
    await expect(page.locator("#sidebar-toggle")).toHaveCSS("height", "44px");
    await fits(page);
  }
});

test("content components keep ink terms, subtle panels and boxed status badges", async ({
  page,
}) => {
  await page.goto(gradient);
  for (const theme of ["light", "dark"] as const) {
    await chooseTheme(page, theme);
    const term = page.locator(".prose .panel .term").first();
    await expect(term).toHaveText("Gradient descent");
    await expect(term).toHaveCSS("color", await tokenColor(page, "ink"));
    expect(await term.evaluate((el) => getComputedStyle(el).color)).not.toBe(
      await tokenColor(page, "accent"),
    );
    await expect(term).toHaveCSS("font-weight", "650");
    await expect(page.locator(".prose .panel").first()).toHaveCSS(
      "border-top-color",
      await tokenColor(page, "border-subtle"),
    );
    await expect(page.locator(".prose thead").first()).toHaveCSS(
      "background-color",
      await tokenColor(page, "surface-subtle"),
    );
  }
  const badge = page.locator(".meta small").first();
  await expect(badge).toHaveText("Sample");
  await expect(badge).toBeVisible();
  await expect(badge).toHaveCSS("border-top-width", "1px");
  await expect(badge).toHaveCSS("border-top-style", "solid");
  await fits(page);
});

test("counts and taxonomy chips read as plain metadata and navigation", async ({
  page,
}) => {
  await page.goto("/");
  const count = page.locator(".topic-count").first();
  await expect(count).toHaveText(/^\d+$/);
  const countStyle = await count.evaluate((el) => {
    const css = getComputedStyle(el);
    return {
      background: css.backgroundColor,
      borderWidth: css.borderTopWidth,
      padding: css.paddingTop,
      numeric: css.fontVariantNumeric,
    };
  });
  expect(countStyle.background).toBe("rgba(0, 0, 0, 0)");
  expect(countStyle.borderWidth).toBe("0px");
  expect(countStyle.padding).toBe("0px");
  expect(countStyle.numeric).toBe("tabular-nums");
  await expect(count).toHaveCSS("color", await tokenColor(page, "muted"));
  await fits(page);

  await page.goto("/topics/");
  const chip = page.locator(".chips a").first();
  await expect(chip).toBeVisible();
  await expect(chip).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(chip).toHaveCSS("border-top-width", "0px");
  const chipCount = chip.locator("span");
  await expect(chipCount).toHaveText(/^\d+$/);
  await expect(chipCount).toHaveCSS("color", await tokenColor(page, "muted"));
  await chip.hover();
  await expect(chip).toHaveCSS("color", await tokenColor(page, "accent"));
  const chipBox = (await chip.boundingBox())!;
  expect(chipBox.height).toBeGreaterThanOrEqual(44);
  await fits(page);
});

test("motion tokens step with the reduced-motion preference", async ({ page }) => {
  await page.goto("/");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(await motionDurations(page)).toEqual([110, 140, 200, 280, 340]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await motionDurations(page)).toEqual([0, 0, 0, 0, 0]);
  await page.emulateMedia({ reducedMotion: "no-preference" });
});

test("typography, status, chrome and shadow tokens resolve in both themes", async ({
  page,
}) => {
  await page.goto("/");
  for (const theme of ["light", "dark"] as const) {
    await chooseTheme(page, theme);
    const tokens = await resolvedTokens(page);
    expect(tokens.mono).toContain("ui-monospace");
    expect(tokens.mono).toContain("Menlo");
    expect(tokens.mono).not.toContain("var(");
    if (theme === "light") {
      expect(tokens).toMatchObject({
        success: "rgb(45, 98, 85)",
        successBg: "rgb(237, 245, 241)",
        successBorder: "rgb(66, 119, 106)",
        danger: "rgb(154, 61, 18)",
        dangerBg: "rgb(252, 240, 233)",
        dangerBorder: "rgb(182, 80, 32)",
        warning: "rgb(133, 77, 14)",
        warningBg: "rgb(251, 245, 230)",
        warningBorder: "rgb(161, 98, 7)",
        info: "rgb(63, 83, 107)",
        infoBg: "rgb(239, 242, 245)",
        infoBorder: "rgb(100, 116, 138)",
        surfaceGlass: "rgba(252, 251, 248, 0.84)",
        accentWash: "rgba(104, 80, 152, 0.09)",
        borderHairline: "rgba(36, 35, 48, 0.08)",
        focusRing: "rgba(104, 80, 152, 0.28)",
      });
      expect(tokens.shadowCard).toContain("rgba(24, 20, 40");
      expect(tokens.shadowCardHover).toContain("rgba(24, 20, 40");
    } else {
      expect(tokens).toMatchObject({
        success: "rgb(138, 191, 171)",
        successBg: "rgb(30, 45, 43)",
        successBorder: "rgb(138, 191, 171)",
        danger: "rgb(255, 164, 108)",
        dangerBg: "rgb(51, 37, 33)",
        dangerBorder: "rgb(255, 164, 108)",
        warning: "rgb(242, 201, 125)",
        warningBg: "rgb(49, 41, 28)",
        warningBorder: "rgb(217, 169, 89)",
        info: "rgb(162, 178, 200)",
        infoBg: "rgb(35, 41, 52)",
        infoBorder: "rgb(162, 178, 200)",
        surfaceGlass: "rgba(27, 27, 35, 0.82)",
        accentWash: "rgba(193, 171, 242, 0.12)",
        borderHairline: "rgba(243, 240, 235, 0.09)",
        focusRing: "rgba(193, 171, 242, 0.34)",
      });
      expect(tokens.shadowCard).toContain("rgba(0, 0, 0");
      expect(tokens.shadowCardHover).toContain("rgba(0, 0, 0");
    }
    expect(tokens.shadowCard).not.toBe("none");
    expect(tokens.shadowCardHover).not.toBe("none");
  }
  await fits(page);
});

test("print resets status, glass, hairline and shadow tokens", async ({ page }) => {
  await page.goto("/");
  await chooseTheme(page, "dark");
  await page.emulateMedia({ media: "print" });
  const tokens = await resolvedTokens(page);
  expect(tokens).toMatchObject({
    success: "rgb(0, 0, 0)",
    successBg: "rgb(245, 245, 245)",
    successBorder: "rgb(102, 102, 102)",
    danger: "rgb(0, 0, 0)",
    dangerBg: "rgb(245, 245, 245)",
    dangerBorder: "rgb(102, 102, 102)",
    warning: "rgb(0, 0, 0)",
    warningBg: "rgb(245, 245, 245)",
    warningBorder: "rgb(102, 102, 102)",
    info: "rgb(0, 0, 0)",
    infoBg: "rgb(245, 245, 245)",
    infoBorder: "rgb(102, 102, 102)",
    surfaceGlass: "rgb(255, 255, 255)",
    accentWash: "rgba(0, 0, 0, 0)",
    borderHairline: "rgb(204, 204, 204)",
    focusRing: "rgba(0, 0, 0, 0)",
    shadowCard: "none",
    shadowCardHover: "none",
    shadowPopover: "none",
    shadowDialog: "none",
  });
  await page.emulateMedia({ media: null });
});

test("shortcut keycaps stay single-line inside their controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1051, height: 800 });
  await page.goto("/");
  const openKbd = page.locator("#open kbd");
  await expect(openKbd).toBeVisible();
  expectKeycapFits(
    await keycapGeometry(page, "#open kbd", "#open"),
    "#open kbd at 1051px",
  );
  await page.setViewportSize({ width: 1050, height: 800 });
  await expect(openKbd).toBeHidden();

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(gradient);
    await page.locator("#reading-toggle").click();
    const panel = page.locator("#reading-panel");
    await expect(panel).toBeVisible();
    const focus = page.locator("#reading-focus");
    await expect(focus).toBeVisible();
    await expect(focus.locator("kbd")).toBeVisible();
    expectKeycapFits(
      await keycapGeometry(page, "#reading-focus kbd", "#reading-panel"),
      `#reading-focus kbd at ${width}px`,
    );
  }
});

function parseColorComponents(value: string): [number, number, number, number] {
  if (value.startsWith("color(srgb")) {
    const parts = value
      .slice(value.indexOf("(") + 1, -1)
      .replace(/^srgb\s+/, "")
      .replace("/", " ")
      .trim()
      .split(/\s+/)
      .map(Number);
    return [parts[0] * 255, parts[1] * 255, parts[2] * 255, parts[3] ?? 1];
  }
  const parts = value
    .slice(value.indexOf("(") + 1, -1)
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}

test("glass masthead blurs, tints per theme, and tracks scrolled state", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const mast = page.locator(".mast");

  for (const theme of ["light", "dark"] as const) {
    await chooseTheme(page, theme);
    await page.evaluate(() =>
      window.scrollTo({ top: 0, behavior: "instant" }),
    );
    await expect
      .poll(() => mast.evaluate((el) => el.hasAttribute("data-scrolled")))
      .toBe(false);
    await expect(mast).toHaveCSS("box-shadow", "none");

    const resting = await mast.evaluate((el) => {
      const css = getComputedStyle(el);
      return {
        background: css.backgroundColor,
        backdropFilter: css.backdropFilter,
        height: el.getBoundingClientRect().height,
      };
    });
    expect(resting.backdropFilter).toContain("blur(10px)");
    expect(resting.height).toBe(76);
    const [r, g, b, alpha] = parseColorComponents(resting.background);
    if (theme === "light") {
      expect(r).toBeCloseTo(252, 0);
      expect(g).toBeCloseTo(251, 0);
      expect(b).toBeCloseTo(248, 0);
      expect(alpha).toBeCloseTo(0.88, 2);
    } else {
      expect(r).toBeCloseTo(27, 0);
      expect(g).toBeCloseTo(27, 0);
      expect(b).toBeCloseTo(35, 0);
      expect(alpha).toBeCloseTo(0.82, 2);
    }

    await page.evaluate(() => window.scrollTo(0, 400));
    await expect(mast).toHaveAttribute("data-scrolled", "true");
    await expect
      .poll(() => mast.evaluate((el) => getComputedStyle(el).boxShadow))
      .not.toBe("none");
    expect(Math.abs((await mast.boundingBox())!.y)).toBeLessThan(1);

    await page.evaluate(() =>
      window.scrollTo({ top: 0, behavior: "instant" }),
    );
    await expect
      .poll(() => mast.evaluate((el) => el.hasAttribute("data-scrolled")))
      .toBe(false);
    await expect(mast).toHaveCSS("box-shadow", "none");
  }
});

test("select menus share one direction-aware keyframe and clean up placement", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");

  const panelState = (selector: string) =>
    page.evaluate((panelSelector) => {
      const panel = document.querySelector<HTMLElement>(panelSelector)!;
      const css = getComputedStyle(panel);
      const [originX, originY] = css.transformOrigin
        .split(/\s+/)
        .map((part) => parseFloat(part));
      const boxWidth = panel.offsetWidth;
      const boxHeight = panel.offsetHeight;
      return {
        placement: panel.getAttribute("data-placement"),
        animationNames: css.animationName.split(",").map((name) => name.trim()),
        duration: css.animationDuration,
        originX,
        originY,
        boxWidth,
        boxHeight,
        offset: css.getPropertyValue("--select-offset").trim(),
      };
    }, selector);

  const themePanel = page.locator("#theme-options");
  await page.locator("#theme").click();
  await expect(themePanel).toBeVisible();
  const bottom = await panelState("#theme-options");
  expect(bottom.placement).toBe("bottom");
  expect(bottom.animationNames).toEqual(["select-reveal"]);
  expect(bottom.duration).toBe("0.14s");
  expect(bottom.offset).toBe("-3px");
  expect(Math.abs(bottom.originX - bottom.boxWidth / 2)).toBeLessThan(1);
  expect(Math.abs(bottom.originY)).toBeLessThan(0.5);
  await page.keyboard.press("Escape");
  await expect(themePanel).toBeHidden();
  expect(await themePanel.getAttribute("data-placement")).toBeNull();

  // Shorten the viewport so the search footer sits near the bottom edge and the
  // language list flips above its trigger without changing its animation.
  await page.setViewportSize({ width: 1440, height: 500 });
  await page.locator("#open").click();
  await expect(page.locator("#site-search")).toBeVisible();
  await page.locator("#site-search input").fill("learning");
  await expect.poll(() => page.locator("#results a").count()).toBeGreaterThanOrEqual(3);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const rect = document.getElementById("search-language")!.getBoundingClientRect();
        return innerHeight - rect.bottom;
      }),
    )
    .toBeLessThan(40);

  const languagePanel = page.locator("#search-language-options");
  await page.locator("#search-language").click();
  await expect(languagePanel).toBeVisible();
  const top = await panelState("#search-language-options");
  expect(top.placement).toBe("top");
  expect(top.animationNames).toEqual(["select-reveal"]);
  expect(top.duration).toBe("0.14s");
  expect(top.offset).toBe("3px");
  expect(Math.abs(top.originX - top.boxWidth / 2)).toBeLessThan(1);
  expect(Math.abs(top.originY - top.boxHeight)).toBeLessThan(1);
  await page.keyboard.press("Escape");
  await expect(languagePanel).toBeHidden();
  expect(await languagePanel.getAttribute("data-placement")).toBeNull();
  await page.keyboard.press("Escape");
  await expect(page.locator("#site-search")).toBeHidden();
});

type PageEnterWindow = Window & {
  __pageEnter?: {
    names: string[];
    transforms: string[];
    progressTops: number[];
  };
};

async function installPageEnterProbe(page: Page) {
  await page.evaluate(() => {
    const state = {
      names: [] as string[],
      transforms: [] as string[],
      progressTops: [] as number[],
    };
    (window as PageEnterWindow).__pageEnter = state;
    document.addEventListener("animationstart", (event) => {
      const target = event.target as HTMLElement | null;
      if (!target?.classList?.contains("page-column")) return;
      const column = target;
      state.names.push(event.animationName);
      state.transforms.push(getComputedStyle(column).transform);
      const trackProgress = () => {
        const progress = document.getElementById("reading-progress");
        if (!column.isConnected || !column.classList.contains("page-enter"))
          return;
        if (progress) state.progressTops.push(progress.getBoundingClientRect().top);
        requestAnimationFrame(trackProgress);
      };
      requestAnimationFrame(trackProgress);
    });
  });
}

async function resetPageEnterProbe(page: Page) {
  await page.evaluate(() => {
    const state = (window as PageEnterWindow).__pageEnter!;
    state.names.length = 0;
    state.transforms.length = 0;
    state.progressTops.length = 0;
  });
}

function pageEnterSnapshot(page: Page) {
  return page.evaluate(() => {
    const state = (window as PageEnterWindow).__pageEnter!;
    return {
      names: [...state.names],
      transforms: [...state.transforms],
      progressTops: [...state.progressTops],
    };
  });
}

test("ClientRouter page-enter lifts collections, fades readers opacity-only, and cleans up", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await installPageEnterProbe(page);

  await page.locator('#nav a[href="/articles/"]').click();
  await expect(page).toHaveURL(/\/articles\/$/);
  await expect
    .poll(async () => (await pageEnterSnapshot(page)).names.length)
    .toBe(1);
  await expect(page.locator(".page-column")).not.toHaveClass(/page-enter/);
  await expect(page.locator(".page-column")).toHaveCSS("transform", "none");
  const collection = await pageEnterSnapshot(page);
  expect(collection.names).toEqual(["page-fade"]);

  await resetPageEnterProbe(page);
  await page.locator('a[href="/articles/gradient-descent/"]').first().click();
  await expect(page).toHaveURL(/\/articles\/gradient-descent\/$/);
  await expect(page.locator("#reading-progress")).toHaveCount(1);
  await expect
    .poll(async () => (await pageEnterSnapshot(page)).progressTops.length)
    .toBeGreaterThan(2);
  await expect(page.locator(".page-column")).not.toHaveClass(/page-enter/);
  await expect(page.locator(".page-column")).toHaveCSS("transform", "none");
  const reader = await pageEnterSnapshot(page);
  expect(reader.names).toEqual(["page-fade-opacity"]);
  expect(reader.transforms).toEqual(["none"]);
  for (const top of reader.progressTops) {
    expect(Math.abs(top - 76), "reader progress stays pinned to viewport").toBeLessThan(
      0.5,
    );
  }
});

test("ClientRouter page-enter uses the opacity-only reduced-motion keyframe", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await installPageEnterProbe(page);

  await page.locator('#nav a[href="/articles/"]').click();
  await expect(page).toHaveURL(/\/articles\/$/);
  await expect
    .poll(async () => (await pageEnterSnapshot(page)).names)
    .toEqual(["page-fade-reduced"]);
  await expect(page.locator(".page-column")).not.toHaveClass(/page-enter/);
  await expect(page.locator(".page-column")).toHaveCSS("transform", "none");
});

test("press detents scale inner masthead children only and stop under reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(gradient);

  const pressSnapshot = (selector: string) =>
    page.evaluate((sel) => {
      const el = document.querySelector<HTMLElement>(sel)!;
      const box = el.getBoundingClientRect();
      const children = [...el.children].filter(
        (child) =>
          !child.classList.contains("select-chevron") &&
          getComputedStyle(child).display !== "none",
      );
      return {
        width: box.width,
        height: box.height,
        transform: getComputedStyle(el).transform,
        transitionDuration: getComputedStyle(el).transitionDuration,
        childTransforms: children.map((child) => getComputedStyle(child).transform),
      };
    }, selector);

  const releasePointer = async () => {
    await page.mouse.move(2, 400);
    await page.mouse.up();
    await page.keyboard.press("Escape");
  };

  for (const { selector, scale } of [
    { selector: "#reading-toggle", scale: "matrix(0.96, 0, 0, 0.96, 0, 0)" },
    { selector: "#theme", scale: "matrix(0.96, 0, 0, 0.96, 0, 0)" },
    { selector: "#open", scale: "matrix(0.97, 0, 0, 0.97, 0, 0)" },
  ]) {
    await page.locator(selector).hover();
    await page.mouse.down();
    if (selector === "#open")
      await expect(page.locator("#open")).toHaveCSS("transition-duration", "0.14s");
    await expect
      .poll(async () => {
        const snap = await pressSnapshot(selector);
        return (
          snap.childTransforms.length > 0 &&
          snap.childTransforms.every((transform) => transform === scale)
        );
      })
      .toBe(true);
    const pressed = await pressSnapshot(selector);
    expect(pressed.width, `${selector} width while pressed`).toBeGreaterThanOrEqual(44);
    expect(pressed.height, `${selector} height while pressed`).toBeGreaterThanOrEqual(44);
    expect(pressed.transform, `${selector} outer box never scales`).toBe("none");
    if (selector === "#open") expect(pressed.transitionDuration).toBe("0.14s");
    await releasePointer();
  }

  // Catch #back-to-top on the very frame it unhides, before entrance settles.
  await page.evaluate(() =>
    window.scrollTo({ top: 0, behavior: "instant" }),
  );
  await expect(page.locator("#back-to-top")).toBeHidden();
  const revealSamples = await page.evaluate(
    () =>
      new Promise<{ width: number; height: number; name: string }[]>((resolve) => {
        const back = document.getElementById("back-to-top")!;
        const samples: { width: number; height: number; name: string }[] = [];
        const observer = new MutationObserver(() => {
          if (back.hidden) return;
          observer.disconnect();
          const measure = () => {
            const box = back.getBoundingClientRect();
            samples.push({
              width: box.width,
              height: box.height,
              name: getComputedStyle(back).animationName,
            });
          };
          measure();
          let frames = 0;
          const nextFrame = () => {
            measure();
            if (++frames < 4) requestAnimationFrame(nextFrame);
            else resolve(samples);
          };
          requestAnimationFrame(nextFrame);
        });
        observer.observe(back, { attributes: true, attributeFilter: ["hidden"] });
        window.scrollTo({ top: 600, behavior: "instant" });
      }),
  );
  expect(revealSamples.length).toBeGreaterThanOrEqual(2);
  for (const sample of revealSamples) {
    expect(sample.width).toBeGreaterThanOrEqual(44);
    expect(sample.height).toBeGreaterThanOrEqual(44);
  }
  expect(revealSamples[0].name).toBe("back-to-top-in");

  // Reduced motion never retains pressed or entrance transforms.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(50);
  for (const selector of ["#reading-toggle", "#theme", "#back-to-top"]) {
    await page.locator(selector).hover();
    await page.mouse.down();
    const pressed = await pressSnapshot(selector);
    expect(pressed.width).toBeGreaterThanOrEqual(44);
    expect(pressed.height).toBeGreaterThanOrEqual(44);
    expect(pressed.transform, `${selector} reduced-motion outer transform`).toBe("none");
    for (const transform of pressed.childTransforms)
      expect(transform, `${selector} reduced-motion child transform`).toBe("none");
    await releasePointer();
  }
});
