import { readFileSync } from "node:fs";
import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { iconPaths } from "../src/lib/icons";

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

async function iconAndInteractiveTokens(page: Page) {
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
    const length = (token: string) =>
      read((el) => el.style.setProperty("width", `var(${token})`), "width");
    const border = (value: string) =>
      read(
        (el) => el.style.setProperty("border", `1px solid ${value}`),
        "border-top-color",
      );
    const raw = (token: string) =>
      getComputedStyle(document.documentElement).getPropertyValue(token).trim();

    const outlineProbe = document.createElement("span");
    outlineProbe.style.position = "absolute";
    outlineProbe.style.visibility = "hidden";
    outlineProbe.style.setProperty(
      "outline",
      "var(--interactive-focus-outline)",
    );
    document.body.append(outlineProbe);
    const outlineStyle = getComputedStyle(outlineProbe);
    const focusOutline = {
      width: outlineStyle.outlineWidth,
      style: outlineStyle.outlineStyle,
      color: outlineStyle.outlineColor,
    };
    outlineProbe.remove();

    return {
      iconsRaw: {
        xs: raw("--icon-xs"),
        sm: raw("--icon-sm"),
        md: raw("--icon-md"),
        lg: raw("--icon-lg"),
      },
      icons: {
        xs: length("--icon-xs"),
        sm: length("--icon-sm"),
        md: length("--icon-md"),
        lg: length("--icon-lg"),
      },
      hoverBorder: border("var(--card-hover-border)"),
      hoverBorderSoft: border("var(--card-hover-border-soft)"),
      expectedHoverBorder: border(
        "color-mix(in srgb, var(--accent) 34%, var(--border-control))",
      ),
      expectedHoverBorderSoft: border(
        "color-mix(in srgb, var(--accent) 22%, var(--border-control))",
      ),
      arrowShift: {
        raw: raw("--interactive-arrow-shift"),
        transform: read(
          (el) =>
            el.style.setProperty(
              "transform",
              "translateX(var(--interactive-arrow-shift))",
            ),
          "transform",
        ),
      },
      focusOutline,
      accent: read(
        (el) => el.style.setProperty("color", "var(--accent)"),
        "color",
      ),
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

test("sort menus open a glass panel with a presentational header", async ({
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
    await tokenColor(page, "surface-floating-glass"),
  );
  await expect(panel).toHaveCSS("backdrop-filter", "blur(12px) saturate(1.12)");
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
    await expect(sort).toHaveCSS("height", "32px");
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

test("icon and interactive tokens resolve in both themes and codebar copies use iconPaths", async ({
  page,
}) => {
  await page.goto(gradient);
  await expect(page.locator(".codebar button svg path").first()).toHaveAttribute(
    "d",
    iconPaths.copy,
  );

  for (const theme of ["light", "dark"] as const) {
    await chooseTheme(page, theme);
    const tokens = await iconAndInteractiveTokens(page);
    expect(
      {
        xs: parseFloat(tokens.iconsRaw.xs),
        sm: parseFloat(tokens.iconsRaw.sm),
        md: parseFloat(tokens.iconsRaw.md),
        lg: parseFloat(tokens.iconsRaw.lg),
      },
      `${theme} icon token declarations`,
    ).toEqual({ xs: 0.875, sm: 1, md: 1.125, lg: 1.25 });
    for (const [token, value] of Object.entries(tokens.iconsRaw))
      expect(value, `${theme} --icon-${token} unit`).toMatch(/^\.?\d*\.?\d+rem$/);
    expect(tokens.icons, `${theme} resolved icon sizes`).toEqual({
      xs: "14px",
      sm: "16px",
      md: "18px",
      lg: "20px",
    });

    expect(tokens.hoverBorder, `${theme} card hover border`).not.toBe("");
    expect(tokens.hoverBorder).not.toContain("var(");
    expect(tokens.hoverBorder).toBe(tokens.expectedHoverBorder);
    expect(tokens.hoverBorderSoft, `${theme} soft card hover border`).not.toBe(
      "",
    );
    expect(tokens.hoverBorderSoft).not.toContain("var(");
    expect(tokens.hoverBorderSoft).toBe(tokens.expectedHoverBorderSoft);
    expect(tokens.hoverBorderSoft).not.toBe(tokens.hoverBorder);

    expect(tokens.arrowShift.raw, `${theme} arrow shift declaration`).toBe(
      "3px",
    );
    expect(tokens.arrowShift.transform, `${theme} arrow shift`).toBe(
      "matrix(1, 0, 0, 1, 3, 0)",
    );
    expect(tokens.focusOutline, `${theme} focus outline`).toEqual({
      width: "2px",
      style: "solid",
      color: tokens.accent,
    });
    expect(tokens.focusOutline.color).not.toContain("rgba");
  }
  await fits(page);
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

function contrastFromColors(color: string, background: string) {
  const parse = (value: string) => {
    const parts = value.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  };
  const lum = (r: number, g: number, b: number) => {
    const f = (v: number) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const fg = parse(color);
  const bg = parse(background);
  const l1 = lum(fg.r, fg.g, fg.b);
  const l2 = lum(bg.r, bg.g, bg.b);
  return {
    bgAlpha: bg.a,
    ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05),
  };
}

async function surfaceContrast(locator: Locator) {
  const palette = await locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { color: cs.color, backgroundColor: cs.backgroundColor };
  });
  return { ...palette, ...contrastFromColors(palette.color, palette.backgroundColor) };
}

test("F13 callout and concept-card craft hold across themes and print", async ({
  page,
}) => {
  await page.goto(gradient);
  const warning = page.locator(".callout.warning").first();
  const card = page.locator(".concept-card").first();
  await expect(warning).toBeVisible();
  await expect(card).toBeVisible();

  // Structure: icon badge + head/body wrappers and three concept bands.
  const iconBadge = warning.locator(".callout-head .callout-icon");
  await expect(iconBadge).toHaveCount(1);
  await expect(iconBadge).toHaveAttribute("aria-hidden", "true");
  await expect(iconBadge.locator("svg")).toHaveCount(1);
  const badgeBox = (await iconBadge.boundingBox())!;
  expect(badgeBox.width).toBeCloseTo(28, 0);
  expect(badgeBox.height).toBeCloseTo(28, 0);
  await expect(warning.locator(".callout-body")).toHaveCount(1);
  await expect(warning.locator(".callout-body p").first()).toBeVisible();

  await expect(card.locator(".concept-head .concept-mark")).toHaveCount(1);
  await expect(card.locator(".concept-head .concept-mark")).toHaveAttribute(
    "aria-hidden",
    "true",
  );
  await expect(card.locator(".concept-head .term")).toHaveText("Gradient descent");
  await expect(card.locator(".concept-body .concept-intuition")).toHaveCount(1);
  await expect(card.locator(".concept-body .katex-display")).toHaveCount(1);
  await expect(card.locator(".concept-takeaway")).toContainText("Takeaway");

  const screenBandPadding = await card.locator(".concept-head").evaluate(
    (el) => parseFloat(getComputedStyle(el).paddingTop),
  );

  for (const theme of ["light", "dark"] as const) {
    await chooseTheme(page, theme);
    const cue = await tokenColor(page, "cue");
    const subtleBorder = await tokenColor(page, "border-subtle");
    const surfaceSubtle = await tokenColor(page, "surface-subtle");
    const surfaceElevated = await tokenColor(page, "surface-elevated");

    // Uniform 1px border in --cue (no side-tab), --ink text and --cue icon stroke.
    for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
      await expect(warning).toHaveCSS(`border-${side.toLowerCase()}-width`, "1px");
      await expect(warning).toHaveCSS(`border-${side.toLowerCase()}-color`, cue);
    }
    await expect(warning).toHaveCSS("border-left-color", cue);
    await expect(warning).toHaveCSS(
      "background-color",
      await tokenColor(page, "warning-bg"),
    );
    await expect(warning).toHaveCSS("color", await tokenColor(page, "ink"));
    await expect(warning.locator(".callout-head svg")).toHaveCSS("stroke", cue);

    // ConceptCard three-band anatomy and elevated surface.
    await expect(card).toHaveCSS("background-color", surfaceElevated);
    await expect(card).toHaveCSS("overflow-x", "clip");
    expect(await card.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe(
      "none",
    );
    const head = card.locator(".concept-head");
    const takeaway = card.locator(".concept-takeaway");
    await expect(head).toHaveCSS("background-color", surfaceSubtle);
    await expect(head).toHaveCSS("border-bottom-width", "1px");
    await expect(head).toHaveCSS("border-bottom-color", subtleBorder);
    await expect(takeaway).toHaveCSS("background-color", surfaceSubtle);
    await expect(takeaway).toHaveCSS("border-top-width", "1px");
    await expect(takeaway).toHaveCSS("border-top-color", subtleBorder);
    await expect(card.locator(".term")).toHaveCSS(
      "color",
      await tokenColor(page, "ink"),
    );
    await expect(card.locator(".term")).toHaveCSS("font-weight", "650");

    // Continuation cue inside the card matches --surface-elevated, not --paper.
    const mathCue = await card.locator(".katex-display").evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.backgroundColor = "var(--cue-surface)";
      el.append(probe);
      const resolved = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return {
        raw: getComputedStyle(el).getPropertyValue("--cue-surface").trim(),
        resolved,
        backgroundImage: getComputedStyle(el).backgroundImage,
      };
    });
    expect(mathCue.resolved).toBe(surfaceElevated);
    expect(mathCue.resolved).not.toBe(await tokenColor(page, "paper"));
    expect(mathCue.backgroundImage.match(/linear-gradient\(/g)).toHaveLength(4);
  }

  await page.emulateMedia({ media: "print" });
  try {
    const printed = await card.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        overflowX: cs.overflowX,
        overflowY: cs.overflowY,
        background: cs.backgroundColor,
        headPadTop: parseFloat(
          getComputedStyle(el.querySelector(".concept-head")!).paddingTop,
        ),
      };
    });
    expect(printed.overflowX).toBe("visible");
    expect(printed.overflowY).toBe("visible");
    expect(printed.background).toBe("rgba(0, 0, 0, 0)");
    expect(printed.headPadTop).toBeGreaterThan(0);
    expect(printed.headPadTop).toBeLessThan(screenBandPadding);
    await fits(page);
  } finally {
    await page.emulateMedia({ media: "screen" });
  }
});

test("F13 architecture diagram keeps locked box, text, port and path contracts", async ({
  page,
}) => {
  await page.goto("/articles/llm-inference/");
  const figure = page.locator("figure.panel.architecture-figure.wide-content");
  await expect(figure).toHaveCount(1);
  await expect(page.locator("svg.architecture:visible")).toHaveCount(1);

  const audit = await page.evaluate(() => {
    return [...document.querySelectorAll("svg.architecture")].map((svg) => {
      const groups = [...svg.querySelectorAll("g")];
      return {
        groupCount: groups.length,
        rectCount: svg.querySelectorAll("rect").length,
        pathCount: svg.querySelectorAll("path").length,
        labels: [...svg.querySelectorAll("text")].map((t) => t.textContent),
        boxes: groups.map((g) => {
          const first = g.firstElementChild;
          const text = g.querySelector("text");
          return {
            tag: first?.tagName,
            width: first?.getAttribute("width"),
            height: first?.getAttribute("height"),
            rx: first?.getAttribute("rx"),
            ports: [...g.querySelectorAll("circle")].map((c) =>
              c.getAttribute("r"),
            ),
            rectInGroup: g.querySelectorAll("rect").length,
            textInGroup: g.querySelectorAll("text").length,
            pathInGroup: g.querySelectorAll("path").length,
            textAttrs: text
              ? {
                  x: text.getAttribute("x"),
                  y: text.getAttribute("y"),
                  anchor: text.getAttribute("text-anchor"),
                  baseline: text.getAttribute("dominant-baseline"),
                  fontSize: text.getAttribute("font-size"),
                }
              : null,
          };
        }),
      };
    });
  });

  expect(audit).toHaveLength(2);
  for (const svg of audit) {
    expect(svg.groupCount).toBe(4);
    expect(svg.rectCount).toBe(4);
    expect(svg.pathCount).toBe(3);
    expect(svg.labels).toEqual(["Prompt", "Prefill", "KV cache", "Decode"]);
    svg.boxes.forEach((box, index) => {
      expect(box.tag).toBe("rect");
      expect(box.width).toBe("124");
      expect(box.height).toBe("54");
      expect(box.rx).toBe("9");
      expect(box.rectInGroup).toBe(1);
      expect(box.textInGroup).toBe(1);
      expect(box.ports.length).toBe(2);
      expect(box.ports.every((r) => r === "2.5")).toBe(true);
      expect(box.pathInGroup).toBe(index < 3 ? 1 : 0);
      expect(box.textAttrs).toEqual({
        x: "62",
        y: "27",
        anchor: "middle",
        baseline: "central",
        fontSize: "13.5",
      });
    });
  }
  await fits(page);
});

test("F13 simulator craft, primary contrast and status surfaces hold in both themes", async ({
  page,
}) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("locale", "en");
    } catch {}
  });
  await page.goto(gradient);
  const sim = page.locator(".simulator");
  await sim.scrollIntoViewIfNeeded();
  await expect(page.locator("astro-island[ssr]")).toHaveCount(0);

  // Exactly one <strong>, and [Step, Play/Pause, Reset] button order with type=button.
  await expect(sim.locator("strong")).toHaveCount(1);
  const statusStrong = sim.locator('strong[role="status"]');
  await expect(statusStrong).toHaveCount(1);
  await expect(statusStrong).toHaveAttribute("aria-live", "polite");
  await expect(statusStrong).toHaveAttribute("aria-atomic", "true");

  const buttons = sim.locator(".actions button");
  await expect(buttons).toHaveCount(3);
  await expect(buttons).toHaveText(["Step", "Play", "Reset"]);
  expect(
    await buttons.evaluateAll((els) =>
      els.every((b) => b instanceof HTMLButtonElement && b.type === "button"),
    ),
  ).toBe(true);

  const primary = page.locator(".simulator .actions button.sim-primary");
  await expect(primary).toHaveAttribute("data-playing", "false");

  for (const theme of ["light", "dark"] as const) {
    await chooseTheme(page, theme);
    await page.mouse.move(2, 2);
    const accent = await tokenColor(page, "accent");
    const accentHover = await tokenColor(page, "accent-hover");
    const paper = await tokenColor(page, "paper");

    await expect(primary).toHaveCSS("background-color", accent);
    const rest = await surfaceContrast(primary);
    expect(rest.bgAlpha, `${theme} primary normal bg alpha`).toBe(1);
    expect(rest.ratio, `${theme} primary normal contrast`).toBeGreaterThanOrEqual(4.5);

    await primary.hover();
    await expect(primary).toHaveCSS("background-color", accentHover);
    await expect(primary).toHaveCSS("color", paper);
    const hovered = await surfaceContrast(primary);
    expect(hovered.bgAlpha, `${theme} primary hover bg alpha`).toBe(1);
    expect(hovered.ratio, `${theme} primary hover contrast`).toBeGreaterThanOrEqual(4.5);

    // Primary stays high-contrast while playing (data-playing="true") too.
    await primary.click();
    await expect(primary).toHaveAttribute("data-playing", "true");
    const playingNormal = await surfaceContrast(primary);
    expect(playingNormal.ratio).toBeGreaterThanOrEqual(4.5);
    await primary.click();
    await expect(primary).toHaveAttribute("data-playing", "false");
    await page.mouse.move(2, 2);
  }

  // .sim-range --fill tracks slider position immediately.
  const rateRange = sim.locator("input.sim-range").first();
  await sim.getByLabel(/Learning rate/).fill("0.5");
  const fillValue = await rateRange.evaluate((el) =>
    getComputedStyle(el).getPropertyValue("--fill").trim(),
  );
  expect(fillValue.endsWith("%")).toBe(true);
  const expectedFill = ((0.5 - 0.01) / (1 - 0.01)) * 100;
  expect(Math.abs(parseFloat(fillValue) - expectedFill)).toBeLessThan(0.05);

  // Calm halo behind the stroked current iterate dot.
  const halo = sim.locator(".sim-halo");
  await expect(halo).toHaveCount(1);
  await expect(halo).toHaveAttribute("r", "11");
  const haloStyle = await halo.evaluate((el) => ({
    fill: getComputedStyle(el).fill,
    opacity: getComputedStyle(el).fillOpacity,
    nextIsPoint: el.nextElementSibling?.classList.contains("sim-point") ?? false,
  }));
  expect(haloStyle.fill).toBe(await tokenColor(page, "cue"));
  expect(haloStyle.opacity).toBe("0.16");
  expect(haloStyle.nextIsPoint).toBe(true);
  const dot = sim.locator(".sim-point");
  await expect(dot).toHaveAttribute("r", "5.5");
  await expect(dot).toHaveCSS("stroke", await tokenColor(page, "paper"));
  expect(await dot.evaluate((el) => parseFloat(getComputedStyle(el).strokeWidth))).toBeCloseTo(1.75, 2);

  // Mono axis labels and four tabular mono metric tiles.
  await expect(sim.locator(".sim-axis-labels")).toHaveCount(1);
  const axisStyle = await sim.locator(".sim-axis-labels text").first().evaluate((el) => {
    const cs = getComputedStyle(el);
    return { family: cs.fontFamily, size: cs.fontSize };
  });
  expect(axisStyle.family).toContain("ui-monospace");
  expect(axisStyle.size).toBe("11px");
  const metricValues = sim.locator(".sim-metrics dd");
  await expect(metricValues).toHaveCount(4);
  for (const dd of await metricValues.all()) {
    const cs = await dd.evaluate((el) => {
      const style = getComputedStyle(el);
      return { family: style.fontFamily, numeric: style.fontVariantNumeric };
    });
    expect(cs.family).toContain("ui-monospace");
    expect(cs.numeric).toContain("tabular-nums");
  }

  // Opaque semantic backgrounds on ready, converged and diverging statuses.
  const expectOpaqueStatus = async (state: string) => {
    const badge = sim.locator(`strong[data-status="${state}"]`);
    await expect(badge).toHaveCount(1);
    const surface = await surfaceContrast(badge);
    expect(surface.bgAlpha, `${state} background alpha`).toBe(1);
    expect(surface.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(surface.ratio, `${state} status text contrast`).toBeGreaterThanOrEqual(4.5);
  };
  await expect(statusStrong).toHaveAttribute("data-status", "ready");
  await expectOpaqueStatus("ready");

  await sim.getByLabel(/Initial/).fill("0");
  await expect(statusStrong).toHaveAttribute("data-status", "converged");
  await expectOpaqueStatus("converged");

  await sim.locator(".select-trigger").click();
  await sim.locator('[role="option"][data-value="1"]').click();
  await sim.getByLabel(/Initial/).fill("2");
  await sim.getByLabel(/Learning rate/).fill("1");
  await sim.getByRole("button", { name: "Step", exact: true }).click();
  await sim.getByRole("button", { name: "Step", exact: true }).click();
  await expect(statusStrong).toHaveAttribute("data-status", "diverging");
  await expectOpaqueStatus("diverging");

  await fits(page);
});

async function navigationTokens(page: Page) {
  return page.evaluate(() => {
    const read = (property: string, value: string, target = property) => {
      const probe = document.createElement("span");
      probe.style.position = "absolute";
      probe.style.visibility = "hidden";
      probe.style.setProperty(property, value);
      document.body.append(probe);
      const resolved = getComputedStyle(probe).getPropertyValue(target).trim();
      probe.remove();
      return resolved;
    };
    return {
      hover: read("background-color", "var(--nav-hover)"),
      pressed: read("background-color", "var(--nav-pressed)"),
      selected: read("background-color", "var(--nav-selected)"),
      selectedBar: getComputedStyle(document.documentElement)
        .getPropertyValue("--nav-selected-bar"),
      treeIndent: read("padding-left", "var(--tree-indent)"),
      ancestorGuide: read(
        "border",
        "1px solid var(--nav-ancestor-guide)",
        "border-top-color",
      ),
      guideMix: read(
        "border",
        "1px solid color-mix(in srgb, var(--accent) 18%, var(--line))",
        "border-top-color",
      ),
      surfaceHover: read("background-color", "var(--surface-hover)"),
      surfaceSelected: read("background-color", "var(--surface-selected)"),
      ink: read("color", "var(--ink)"),
      sidebar: read("background-color", "var(--surface-sidebar)"),
      elevated: read("background-color", "var(--surface-elevated)"),
    };
  });
}

function compositeOver(foreground: string, background: string) {
  const [fr, fg, fb, fa] = parseColorComponents(foreground);
  const [br, bg, bb] = parseColorComponents(background);
  return [
    fr * fa + br * (1 - fa),
    fg * fa + bg * (1 - fa),
    fb * fa + bb * (1 - fa),
  ] as [number, number, number];
}

function colorLuminance([r, g, b]: [number, number, number]) {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function colorContrast(
  foreground: [number, number, number],
  background: [number, number, number],
) {
  const a = colorLuminance(foreground);
  const b = colorLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test("F1 nav hover/selected tokens, non-wrapping keycaps and vertical collapse icon hold in both themes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(gradient);
  for (const theme of ["light", "dark"] as const) {
    await chooseTheme(page, theme);
    const tokens = await navigationTokens(page);
    const hover = parseColorComponents(tokens.hover);

    // --nav-hover is a non-empty translucent tint, distinct from the selected fill.
    expect(tokens.hover).not.toBe("");
    expect(tokens.hover).not.toContain("var(");
    expect(hover[3]).toBeGreaterThan(0);
    expect(hover[3]).toBeLessThan(1);
    expect(tokens.hover).not.toBe(tokens.selected);
    expect(tokens.hover).not.toBe(tokens.surfaceSelected);
    expect(tokens.selected).toBe(tokens.surfaceSelected);
    expect(tokens.selectedBar).toBe("");
    expect(tokens.treeIndent).toBe("13.6px");
    expect(tokens.ancestorGuide).toBe(tokens.guideMix);

    // Hovered ink keeps >= 4.5:1 on both navigation surfaces after compositing.
    const ink = parseColorComponents(tokens.ink);
    const inkRgb = [ink[0], ink[1], ink[2]] as [number, number, number];
    expect(parseColorComponents(tokens.pressed)[3]).toBeCloseTo(theme === "light" ? 0.10 : 0.13, 3);
    expect(
      colorContrast(inkRgb, compositeOver(tokens.pressed, tokens.sidebar)),
      `${theme} --ink contrast on --nav-pressed over --surface-sidebar`,
    ).toBeGreaterThanOrEqual(4.5);
    for (const surface of [tokens.sidebar, tokens.elevated]) {
      const ratio = colorContrast(inkRgb, compositeOver(tokens.hover, surface));
      expect(
        ratio,
        `${theme} --nav-hover --ink contrast on ${surface}`,
      ).toBeGreaterThanOrEqual(4.5);
    }

    // Collapse-all paints the vertical hierarchy collapse glyph, not side bars.
    const collapsePath = page.locator("#tree-collapse-all svg path");
    await expect(collapsePath).toHaveAttribute(
      "d",
      "M7 4l5 5 5-5M7 20l5-5 5 5",
    );
    expect(await collapsePath.getAttribute("d")).not.toContain("M6 4v16");

    // Global keycaps never wrap mid-word despite body overflow-wrap: anywhere.
    // A normal-flow probe sees the rule's inline-flex; flex-item keycaps are
    // blockified by layout but keep the same alignment and no-wrap properties.
    const globalKeycap = await page.evaluate(() => {
      const kbd = document.createElement("kbd");
      kbd.textContent = "⌘ K";
      document.body.append(kbd);
      const css = getComputedStyle(kbd);
      const style = {
        display: css.display,
        alignItems: css.alignItems,
        justifyContent: css.justifyContent,
        gap: css.gap,
        whiteSpace: css.whiteSpace,
        overflowWrap: css.overflowWrap,
        wordBreak: css.wordBreak,
        flexShrink: css.flexShrink,
      };
      kbd.remove();
      return style;
    });
    expect(globalKeycap).toEqual({
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      gap: "4px",
      whiteSpace: "nowrap",
      overflowWrap: "normal",
      wordBreak: "normal",
      flexShrink: "0",
    });

    const expectKeycapNoWrap = async (keycap: Locator) => {
      await expect(keycap).toHaveCSS("align-items", "center");
      await expect(keycap).toHaveCSS("justify-content", "center");
      await expect(keycap).toHaveCSS("gap", "4px");
      await expect(keycap).toHaveCSS("white-space", "nowrap");
      await expect(keycap).toHaveCSS("overflow-wrap", "normal");
      await expect(keycap).toHaveCSS("word-break", "normal");
      await expect(keycap).toHaveCSS("flex-shrink", "0");
    };
    const keycap = page.locator("#open kbd");
    await expect(keycap).toBeVisible();
    await expectKeycapNoWrap(keycap);

    await page.locator("#reading-toggle").click();
    await expect(page.locator("#reading-panel")).toBeVisible();
    const readingKeycap = page.locator("#reading-focus kbd");
    await expect(readingKeycap).toBeVisible();
    await expectKeycapNoWrap(readingKeycap);
    await page.locator("#reading-close").click();
    await expect(page.locator("#reading-panel")).toBeHidden();
    await page.mouse.move(2, 2);
  }
  await fits(page);
});

test("tree and palette control timings use the shared press token", () => {
  for (const file of ["src/components/KnowledgeSidebar.astro", "src/styles/global/palette.css"]) {
    const source = readFileSync(file, "utf8");
    expect(source, file).not.toMatch(/\b(?:100|120)ms\b/);
    expect(source, file).toContain("transform var(--dur-press)");
  }
});

for (const coarse of [false, true]) {
  test.describe(coarse ? "coarse pointer" : "fine pointer", () => {
    test.use({ hasTouch: coarse });

    test("press scales only inner controls and respects reduced motion", async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem("sz:reading-positions:v1", JSON.stringify({
          "gradient-descent": { ratio: 0.47, position: 17, updatedAt: 123 },
        }));
      });
      await page.goto(gradient);
      expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(coarse);
      const compact = coarse ? 0.92 : 0.96;
      const glyph = coarse ? 0.92 : 0.95;
      const toolbar = coarse ? 0.95 : 0.975;
      const wide = coarse ? 0.95 : 0.985;

      // Hold the mouse down even in a touch context so :active can be sampled
      // before release. Release over panel padding to avoid invoking the action.
      async function press(selector: string, scale: number, rotated = false) {
        const button = page.locator(selector).first();
        await button.hover();
        const rest = (await button.boundingBox())!;
        await page.mouse.down();
        const state = await button.evaluate(async (el) => {
          await Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished));
          const box = el.getBoundingClientRect();
          const panel = el.closest("#reading-panel, #site-search, #tree-drawer")?.getBoundingClientRect();
          const children = [...el.children].filter((child) =>
            child.getClientRects().length && !child.matches(".select-chevron, #back-to-top-footer > span"),
          );
          return {
            active: el.matches(":active"),
            width: box.width,
            height: box.height,
            outer: getComputedStyle(el).transform,
            transforms: children.map((child) => getComputedStyle(child).transform),
            durations: children.map((child) => getComputedStyle(child).transitionDuration),
            release: { x: (panel?.left ?? 0) + 3, y: (panel?.top ?? 0) + 24 },
          };
        });
        await page.mouse.move(state.release.x, state.release.y);
        await page.mouse.up();
        expect(state.active, selector).toBe(true);
        expect(state.outer, selector).toBe("none");
        expect(state.width, selector).toBe(rest.width);
        expect(state.height, selector).toBe(rest.height);
        // Fine-pointer twisties tile the compact tree column with their link.
        if (coarse || !rotated) {
          expect(state.width, selector).toBeGreaterThanOrEqual(44);
          expect(state.height, selector).toBeGreaterThanOrEqual(44);
        }
        expect(state.transforms.length, selector).toBeGreaterThan(0);
        const expected = rotated
          ? `matrix(0, ${scale}, -${scale}, 0, 0, 0)`
          : scale === 1 ? "none" : `matrix(${scale}, 0, 0, ${scale}, 0, 0)`;
        for (const transform of state.transforms) expect(transform, selector).toBe(expected);
        if (scale !== 1)
          for (const duration of state.durations) expect(duration, selector).toBe("0.11s");
      }

      await press("#sidebar-toggle", compact);
      for (const selector of [
        "[data-bookmark]", '[data-copy="markdown"]', "[data-cite]",
        "[data-print]", "[data-resume]", "[data-dismiss]",
      ]) await press(selector, toolbar);

      await page.click("#reading-toggle");
      await expect(page.locator("#reading-toggle")).toHaveCSS("color", await tokenColor(page, "accent"));
      const settings = page.locator("#reading-panel button");
      expect(await settings.evaluateAll((buttons) => buttons.every((button) =>
        button.children.length > 0 && ![...button.childNodes].some(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
        ),
      ))).toBe(true);
      for (const selector of ["#reading-close", ".segments button", ".stepper button:enabled"])
        await press(selector, compact);
      for (const selector of ["#reading-focus", "#reading-reset-scope", "#reading-reset"])
        await press(selector, wide);
      await page.keyboard.press("Escape");

      if (mobile(page)) await page.click("#sidebar-toggle");
      await expect(page.locator(".tree-tags button").first()).toHaveCSS(
        "transition-duration", "0.11s, 0.11s, 0.11s, 0.11s",
      );
      await press("#tree-collapse-all", glyph);
      await press('.twisty[aria-expanded="true"]', glyph, true);
      if (mobile(page)) await page.keyboard.press("Escape");

      await press("#open", coarse ? (mobile(page) ? compact : 0.95) : 0.97);
      await page.click("#open");
      await page.fill("#site-search input", "optimization");
      await press("#site-search button.search-clear", glyph);
      await press("#site-search button.close", glyph);
      await page.keyboard.press("Escape");

      const back = mobile(page) ? "#back-to-top-footer" : "#back-to-top";
      await page.evaluate(() => scrollTo({ top: 600, behavior: "instant" }));
      await press(back, compact);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await press(back, 1);
      await press("[data-bookmark]", 1);
      await page.click("#reading-toggle");
      await press("#reading-close", 1);
      await press("#reading-reset", 1);
      await page.keyboard.press("Escape");
      if (mobile(page)) await page.click("#sidebar-toggle");
      await press('.twisty[aria-expanded="true"]', 1, true);

      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto("/articles/");
      const sort = page.locator("#article-sort");
      await sort.hover();
      await expect(sort).toHaveCSS("background-color", await tokenColor(page, coarse ? "surface-subtle" : "surface-hover"));
      await press("#article-sort", coarse ? 0.95 : 0.97);
      await sort.click();
      await expect(sort).toHaveCSS("background-color", await tokenColor(page, "surface-hover"));
    });
  });
}

test("pressing navigation rows and article content never transforms them", async ({ page }) => {
  const press = async (selector: string) => {
    const row = page.locator(selector).first();
    await row.hover();
    await page.mouse.down();
    expect(await row.evaluate((el) => el.matches(":active")), selector).toBe(true);
    await expect(row).toHaveCSS("transform", "none");
    await page.mouse.move(3, 24);
    await page.mouse.up();
  };
  await page.goto("/articles/");
  await press(".article-list .row");
  await page.goto(gradient);
  if (mobile(page)) await page.click("details.toc summary");
  await press(".toc:visible a");
  for (const selector of [".prose > p", ".prose .katex-display", ".prose pre"])
    await press(selector);
  if (mobile(page)) await page.click("#sidebar-toggle");
  await press("#knowledge-sidebar [data-post]");
});
