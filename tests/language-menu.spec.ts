import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  test,
  type Page,
} from "@playwright/test";

const article = "/articles/gradient-descent/";
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] as const;

async function prepare(
  page: Page,
  theme: "light" | "dark",
  locale: "en" | "zh-CN",
) {
  await page.addInitScript(
    ({ theme, locale }) => {
      localStorage.setItem("theme", theme);
      localStorage.setItem("locale", locale);
    },
    { theme, locale },
  );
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

test("topbar shows the current language and its menu marks the active locale", async ({
  page,
}) => {
  await prepare(page, "light", "en");
  await page.goto("/");
  const trigger = page.locator("#language");
  const current = trigger.locator(".language-current");
  const panel = page.locator("#language-options");
  const options = panel.getByRole("option");

  await expect(trigger).toHaveAttribute("value", "en");
  await expect(current).toHaveText("EN");
  await expect(current).toHaveAttribute("lang", "en");
  await expect(trigger).toHaveAccessibleName("Interface language: EN");
  await expect(trigger).toHaveAttribute("title", "Interface language: EN");
  await expect(panel).toHaveAttribute("popover", "auto");
  await expect(panel).toBeHidden();

  await trigger.click();
  await expect(panel).toBeVisible();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(panel).toHaveAttribute("role", "listbox");
  await expect(panel.locator(".select-header")).toHaveText(
    "Interface language",
  );
  await expect(options).toHaveText(["English", "简体中文"]);
  await expect(panel.locator('[data-value="en"] span[lang]')).toHaveAttribute(
    "lang",
    "en",
  );
  await expect(panel.locator('[data-value="zh-CN"] span[lang]')).toHaveAttribute(
    "lang",
    "zh-CN",
  );
  await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "false");
  await expect(options.nth(0).locator(".select-check")).toHaveCSS(
    "visibility",
    "visible",
  );
  await expect(options.nth(1).locator(".select-check")).toHaveCSS(
    "visibility",
    "hidden",
  );

  await options.nth(1).click();
  await expect(panel).toBeHidden();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(page.locator("html")).toHaveAttribute("data-lang", "zh");
  expect(await page.evaluate(() => localStorage.getItem("locale"))).toBe(
    "zh-CN",
  );
  await expect(current).toHaveText("中文");
  await expect(current).toHaveAttribute("lang", "zh-CN");
  await expect(trigger).toHaveAttribute("value", "zh-CN");
  await expect(trigger).toHaveAccessibleName("界面语言：中文");
  await expect(trigger).toHaveAttribute("title", "界面语言：中文");

  await trigger.click();
  await expect(panel).toBeVisible();
  await expect(panel.locator(".select-header")).toHaveText("界面语言");
  await expect(options).toHaveText(["English", "简体中文"]);
  await expect(options.nth(0)).toHaveAttribute("aria-selected", "false");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(options.nth(1).locator(".select-check")).toHaveCSS(
    "visibility",
    "visible",
  );
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await options.nth(0).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("data-lang", "en");
  await expect(page.locator("html")).not.toHaveAttribute("data-lang", "zh");
  await expect(current).toHaveText("EN");
  await expect(current).toHaveAttribute("lang", "en");
  await expect(trigger).toHaveAccessibleName("Interface language: EN");
});

test("topbar and search dialog language menus stay synchronized in both directions", async ({
  page,
}) => {
  await prepare(page, "light", "en");
  await page.goto("/");
  const topTrigger = page.locator("#language");
  const topPanel = page.locator("#language-options");
  const dialog = page.locator("#site-search");
  const dialogTrigger = page.locator("#search-language");
  const dialogPanel = page.locator("#search-language-options");
  const en = dialogPanel.locator('[data-value="en"]');
  const zh = dialogPanel.locator('[data-value="zh-CN"]');

  await page.locator("#open").click();
  await expect(dialog).toBeVisible();
  await expect(dialogTrigger.locator(".language-current")).toHaveText("EN");
  await expect(dialogPanel).toBeHidden();

  await dialogTrigger.click();
  await expect(dialogPanel).toBeVisible();
  await expect(dialog).toBeVisible();
  await expect(dialogPanel.locator(".select-header")).toHaveText(
    "Interface language",
  );
  await expect(en).toHaveAttribute("aria-selected", "true");
  await expect(zh).toHaveAttribute("aria-selected", "false");
  await expect(en).toBeFocused();

  // Escape closes only the menu: the dialog stays open and focus returns.
  await page.keyboard.press("Escape");
  await expect(dialogPanel).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(dialogTrigger).toBeFocused();

  await dialogTrigger.press("ArrowDown");
  await expect(dialogPanel).toBeVisible();
  await expect(en).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(zh).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialogPanel).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(dialogTrigger).toBeFocused();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(dialogTrigger.locator(".language-current")).toHaveText("中文");
  await expect(topTrigger.locator(".language-current")).toHaveText("中文");
  await expect(topTrigger).toHaveAttribute("value", "zh-CN");
  await expect(dialogTrigger).toHaveAttribute("value", "zh-CN");
  await expect(dialogPanel.locator('[data-value="zh-CN"]')).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(topPanel.locator('[data-value="zh-CN"]')).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(topPanel.locator('[data-value="en"]')).toHaveAttribute(
    "aria-selected",
    "false",
  );

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await topTrigger.click();
  await expect(topPanel).toBeVisible();
  await expect(topPanel.locator(".select-header")).toHaveText("界面语言");
  await expect(topPanel.locator('[data-value="en"]')).toHaveAttribute(
    "aria-selected",
    "false",
  );
  await expect(topPanel.locator('[data-value="zh-CN"]')).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await topPanel.locator('[data-value="en"]').click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(topTrigger.locator(".language-current")).toHaveText("EN");
  await expect(dialogTrigger.locator(".language-current")).toHaveText("EN");
  await expect(dialogPanel.locator('[data-value="en"]')).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(dialogPanel.locator('[data-value="zh-CN"]')).toHaveAttribute(
    "aria-selected",
    "false",
  );

  await page.locator("#open").click();
  await expect(dialog).toBeVisible();
  await dialogTrigger.click();
  await expect(dialogPanel).toBeVisible();
  await expect(dialogPanel.locator('[data-value="en"]')).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await dialogPanel.locator('[data-value="zh-CN"]').click();
  await expect(dialog).toBeVisible();
  await expect(dialogTrigger).toBeFocused();
  await expect(topPanel.locator('[data-value="zh-CN"]')).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(topTrigger.locator(".language-current")).toHaveText("中文");
});

test("keyboard navigation works in both language menus", async ({ page }) => {
  await prepare(page, "light", "en");
  await page.goto("/");
  const trigger = page.locator("#language");
  const panel = page.locator("#language-options");
  const en = panel.locator('[data-value="en"]');
  const zh = panel.locator('[data-value="zh-CN"]');

  await trigger.focus();
  await page.keyboard.press("ArrowDown");
  await expect(panel).toBeVisible();
  await expect(en).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(zh).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(en).toBeFocused();
  await page.keyboard.press("Space");
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  await trigger.focus();
  await page.keyboard.press("ArrowDown");
  await expect(panel).toBeVisible();
  await expect(en).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(zh).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");

  await trigger.click();
  await expect(panel).toBeVisible();
  await expect(zh).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");

  await trigger.click();
  await expect(panel).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(panel).toBeHidden();
  await expect(trigger).not.toBeFocused();

  await trigger.click();
  await expect(panel).toBeVisible();
  await page.mouse.click(2, 2);
  await expect(panel).toBeHidden();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");

  await page.locator("#open").click();
  const dialog = page.locator("#site-search");
  const dialogTrigger = page.locator("#search-language");
  const dialogPanel = page.locator("#search-language-options");
  const dialogEn = dialogPanel.locator('[data-value="en"]');
  const dialogZh = dialogPanel.locator('[data-value="zh-CN"]');
  await expect(dialog).toBeVisible();

  await dialogTrigger.focus();
  await page.keyboard.press("ArrowDown");
  await expect(dialogPanel).toBeVisible();
  await expect(dialogZh).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(dialogEn).toBeFocused();
  await page.keyboard.press("Space");
  await expect(dialogPanel).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(dialogTrigger).toBeFocused();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  await dialogTrigger.press("ArrowDown");
  await expect(dialogPanel).toBeVisible();
  await expect(dialogEn).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(dialogZh).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialogPanel).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(dialogTrigger).toBeFocused();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");

  await dialogTrigger.click();
  await expect(dialogPanel).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(dialogPanel).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(dialogTrigger).not.toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("interface language leaves authored article language metadata untouched", async ({
  page,
}) => {
  await prepare(page, "light", "en");
  await page.goto(article);
  const trigger = page.locator("#language");
  const panel = page.locator("#language-options");
  const prose = page.locator("article .prose");
  const heading = page.locator("article h1");
  const summary = page.locator("article .summary");
  const chapterTitle = page.locator(".chapters a[rel=next] span").last();

  for (const element of [prose, heading, summary, chapterTitle])
    await expect(element).toHaveAttribute("lang", "en");

  await trigger.click();
  await expect(panel).toBeVisible();
  await panel.locator('[data-value="zh-CN"]').click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");

  for (const element of [prose, heading, summary, chapterTitle])
    await expect(element).toHaveAttribute("lang", "en");
  await expect(page.locator("article .prose h2").first()).toContainText(
    "The update rule",
  );

  await trigger.click();
  await expect(panel).toBeVisible();
  await panel.locator('[data-value="en"]').click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  for (const element of [prose, heading, summary, chapterTitle])
    await expect(element).toHaveAttribute("lang", "en");
  await page.goto("/articles/reliable-agents/");
  const relatedTitle = page.locator("section.related > a strong");
  await expect(relatedTitle).toHaveAttribute("lang", "en");
  for (const [locale, text] of [["zh-CN", "延伸阅读"], ["en", "Continue reading"]]) {
    await trigger.click();
    await panel.locator(`[data-value="${locale}"]`).click();
    await expect(page.locator(".related h2")).toHaveText(text);
    await expect(relatedTitle).toHaveAttribute("lang", "en");
  }
});

test("mobile masthead has no horizontal overflow at 320px and 390px", async ({
  page,
}) => {
  await page.goto("/");
  for (const [width, height] of [
    [320, 568],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const theme of ["light", "dark"] as const) {
      for (const locale of ["en", "zh-CN"] as const) {
        await page.evaluate(
          ({ theme, locale }) => {
            localStorage.setItem("theme", theme);
            localStorage.setItem("locale", locale);
          },
          { theme, locale },
        );
        await page.reload();
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <=
              document.documentElement.clientWidth,
          ),
          `${width} ${theme} ${locale}`,
        ).toBe(true);
        const wrap = page.locator(".mast .wrap");
        expect(
          await wrap.evaluate((el) => el.scrollWidth <= el.clientWidth),
          `${width} ${theme} ${locale} masthead`,
        ).toBe(true);
        const trigger = page.locator("#language");
        const box = (await trigger.boundingBox())!;
        const mast = (await wrap.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x).toBeGreaterThanOrEqual(mast.x - 0.5);
        expect(box.x + box.width).toBeLessThanOrEqual(mast.x + mast.width + 0.5);
        await expect(trigger.locator(".language-current")).toHaveText(
          locale === "en" ? "EN" : "中文",
        );
      }
    }
  }
});

test("language menus pass axe WCAG A/AA checks open and closed in both themes, locales and viewports", async ({
  page,
}) => {
  test.slow();
  await page.goto("/");
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const theme of ["light", "dark"] as const) {
      for (const locale of ["en", "zh-CN"] as const) {
        await page.evaluate(
          ({ theme, locale }) => {
            localStorage.setItem("theme", theme);
            localStorage.setItem("locale", locale);
          },
          { theme, locale },
        );
        await page.reload();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        const context = `${width} ${theme} ${locale}`;
        const topTrigger = page.locator("#language");
        const topPanel = page.locator("#language-options");
        const dialog = page.locator("#site-search");
        const dialogTrigger = page.locator("#search-language");
        const dialogPanel = page.locator("#search-language-options");

        await expect(topPanel).toBeHidden();
        await expectNoAxeViolations(page, `${context} topbar menu closed`);
        await topTrigger.click();
        await expect(topPanel).toBeVisible();
        await expectNoAxeViolations(page, `${context} topbar menu open`);
        await page.keyboard.press("Escape");
        await expect(topPanel).toBeHidden();

        await page.locator("#open").click();
        await expect(dialog).toBeVisible();
        await expect(dialogPanel).toBeHidden();
        await expectNoAxeViolations(page, `${context} search menu closed`);
        await dialogTrigger.click();
        await expect(dialogPanel).toBeVisible();
        await expectNoAxeViolations(page, `${context} search menu open`);
        await page.keyboard.press("Escape");
        await expect(dialogPanel).toBeHidden();
        await expect(dialog).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
      }
    }
  }
});
