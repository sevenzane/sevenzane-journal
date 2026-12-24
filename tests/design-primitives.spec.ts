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
