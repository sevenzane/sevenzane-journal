import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// WCAG A/AA baseline. Rules stay enabled globally: the gate expects zero
// violations on every scanned state, in both themes, locales and viewports.
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] as const;
const mobile = (page: Page) => page.viewportSize()!.width < 930;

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

const labelPages = [
  "/",
  "/articles/",
  "/topics/",
  "/series/",
  "/archive/",
  "/about/",
  "/articles/reliable-agents/",
  "/articles/gradient-descent/",
  "/series/neural-optimization/",
] as const;

const filterPaths = {
  tree: '#knowledge-sidebar label[for="tree-filter"]',
  explorer: '.article-filters label[for="article-filter"]',
} as const;

type Preferences = { theme: "light" | "dark"; locale: "en" | "zh-CN" };
const stateCombos: { preferences: Preferences; label: string }[] = [
  { preferences: { theme: "light", locale: "en" }, label: "light EN" },
  { preferences: { theme: "dark", locale: "zh-CN" }, label: "dark ZH" },
];
const pageMatrix: {
  preferences: Preferences;
  label: string;
  paths: string[];
}[] = [
  {
    preferences: { theme: "light", locale: "en" },
    label: "light EN",
    paths: ["/", "/archive/"],
  },
  {
    preferences: { theme: "light", locale: "zh-CN" },
    label: "light ZH",
    paths: ["/topics/", "/articles/llm-inference/"],
  },
  {
    preferences: { theme: "dark", locale: "en" },
    label: "dark EN",
    paths: ["/series/", "/about/", "/articles/gradient-descent/"],
  },
  {
    preferences: { theme: "dark", locale: "zh-CN" },
    label: "dark ZH",
    paths: ["/articles/", "/articles/reliable-agents/"],
  },
];

async function prepare(page: Page, preferences: Preferences) {
  await page.addInitScript(({ theme, locale }) => {
    localStorage.setItem("theme", theme);
    localStorage.setItem("locale", locale);
  }, preferences);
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

type LabelReport = {
  html: string;
  hasControl: boolean;
  control: string | null;
  accessibleText: string;
};

async function labelReports(page: Page) {
  return page.locator("label").evaluateAll((labels): LabelReport[] =>
    labels.map((element) => {
      const label = element as HTMLLabelElement;
      const control = label.control;
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      let accessibleText = "";
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        let parent = node.parentElement;
        let hidden = false;
        while (parent && parent !== label) {
          if (parent.getAttribute("aria-hidden") === "true") {
            hidden = true;
            break;
          }
          parent = parent.parentElement;
        }
        if (!hidden) accessibleText += " " + (node.textContent ?? "");
      }
      return {
        html: label.outerHTML.replace(/\s+/g, " ").slice(0, 220),
        hasControl: control !== null,
        control: control
          ? control.tagName.toLowerCase() + (control.id ? `#${control.id}` : "")
          : null,
        accessibleText: accessibleText.replace(/\s+/g, " ").trim(),
      };
    }),
  );
}

test("every label on key pages has an associated control and accessible text", async ({
  page,
}) => {
  for (const path of labelPages) {
    await page.goto(path);
    const labels = await labelReports(page);
    expect(labels.length, `${path}: expected labels on the page`).toBeGreaterThan(
      0,
    );
    for (const label of labels) {
      expect(
        label.hasControl,
        `${path}: label without a control (${label.html})`,
      ).toBe(true);
      expect(
        label.accessibleText,
        `${path}: label has no accessible text (${label.html})`,
      ).not.toBe("");
    }
  }
});

test("filter labels are the sole accessible names and sr-only hides their text", async ({
  page,
}) => {
  await page.goto("/articles/");
  const treeInput = page.locator("#tree-filter");
  const explorerInput = page.locator("#article-filter");
  const treeLabel = page.locator(filterPaths.tree);
  const explorerLabel = page.locator(filterPaths.explorer);
  const openTree = async () => {
    if (mobile(page)) {
      await page.locator("#sidebar-toggle").click();
      await expect(page.locator("#tree-drawer")).toBeVisible();
    }
    await expect(treeInput).toBeVisible();
  };
  const closeTree = async () => {
    if (mobile(page)) {
      await page.keyboard.press("Escape");
      await expect(page.locator("#tree-drawer")).toBeHidden();
    }
  };

  await expect(treeInput).toHaveCount(1);
  await expect(explorerInput).toHaveCount(1);
  await expect(treeInput).not.toHaveAttribute("aria-label");
  await expect(explorerInput).not.toHaveAttribute("aria-label");
  await expect(treeInput).not.toHaveAttribute("data-zh-aria");
  await expect(explorerInput).not.toHaveAttribute("data-zh-aria");
  await expect(treeLabel).toHaveAttribute("for", "tree-filter");
  await expect(explorerLabel).toHaveAttribute("for", "article-filter");
  await expect(treeInput).toHaveAttribute("id", "tree-filter");
  await expect(explorerInput).toHaveAttribute("id", "article-filter");
  await expect(explorerLabel).toHaveClass(/\bkeyword\b/);

  for (const label of [treeLabel, explorerLabel]) {
    await expect(label.locator(".sr-only")).toHaveCount(1);
    await expect(label.locator("svg")).toHaveAttribute("aria-hidden", "true");
    const srOnly = label.locator(".sr-only");
    const style = await srOnly.evaluate((element) => {
      const css = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      return {
        position: css.position,
        width: css.width,
        height: css.height,
        overflow: css.overflow,
        whiteSpace: css.whiteSpace,
        clipPath: css.clipPath,
        boxWidth: box.width,
        boxHeight: box.height,
      };
    });
    expect(style.position).toBe("absolute");
    expect(style.width).toBe("1px");
    expect(style.height).toBe("1px");
    expect(style.overflow).toBe("hidden");
    expect(style.whiteSpace).toBe("nowrap");
    expect(style.clipPath, "sr-only clips its text").toBe("inset(50%)");
    expect(style.boxWidth).toBeLessThanOrEqual(1);
    expect(style.boxHeight).toBeLessThanOrEqual(1);
  }

  await expect(explorerInput).toHaveAccessibleName("Filter articles");
  await expect(explorerLabel.locator(".sr-only")).toHaveText("Filter articles");
  await openTree();
  await expect(treeInput).toHaveAccessibleName("Filter tree");
  await expect(treeLabel.locator(".sr-only")).toHaveText("Filter tree");
  for (const label of [treeLabel, explorerLabel]) {
    const geometry = await label.evaluate((element) => {
      const input = element.querySelector("input")!;
      const labelBox = element.getBoundingClientRect();
      const inputBox = input.getBoundingClientRect();
      return {
        labelWidth: labelBox.width,
        labelHeight: labelBox.height,
        inputWidth: inputBox.width,
        inputHeight: inputBox.height,
      };
    });
    expect(Math.abs(geometry.labelWidth - geometry.inputWidth)).toBeLessThan(
      1,
    );
    expect(Math.abs(geometry.labelHeight - geometry.inputHeight)).toBeLessThan(
      1,
    );
  }
  await closeTree();

  await switchLanguage(page);
  await expect(explorerInput).toHaveAccessibleName("筛选文章");
  await expect(explorerLabel.locator(".sr-only")).toHaveText("筛选文章");
  await expect(explorerInput).toHaveAttribute("placeholder", "筛选文章…");
  await openTree();
  await expect(treeInput).toHaveAccessibleName("筛选目录");
  await expect(treeLabel.locator(".sr-only")).toHaveText("筛选目录");
  await closeTree();

  await switchLanguage(page);
  await expect(explorerInput).toHaveAccessibleName("Filter articles");
  await expect(explorerLabel.locator(".sr-only")).toHaveText("Filter articles");
  await openTree();
  await expect(treeInput).toHaveAccessibleName("Filter tree");
  await expect(treeLabel.locator(".sr-only")).toHaveText("Filter tree");
});

for (const { preferences, label, paths } of pageMatrix) {
  test(`axe: core pages pass in ${label}`, async ({ page }) => {
    await prepare(page, preferences);
    for (const path of paths) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme",
        preferences.theme,
      );
      await expect(page.locator("html")).toHaveAttribute(
        "lang",
        preferences.locale,
      );
      await expectNoAxeViolations(page, `${label} ${path}`);
    }
  });
}

for (const { preferences, label } of stateCombos) {
  test(`axe: knowledge tree open and filtered passes in ${label}`, async ({
    page,
  }) => {
    await prepare(page, preferences);
    await page.goto("/articles/");
    if (mobile(page)) {
      await page.locator("#sidebar-toggle").click();
      await expect(page.locator("#tree-drawer")).toBeVisible();
    }
    const filter = page.locator("#tree-filter");
    await expect(filter).toBeVisible();
    await filter.fill("optim");
    await expect(filter).toHaveValue("optim");
    await expect(page.locator("#tree-summary")).not.toHaveText("");
    await expectNoAxeViolations(page, `${label} knowledge tree filtered`);
  });

  test(`axe: search dialog open passes in ${label}`, async ({ page }) => {
    await prepare(page, preferences);
    await page.goto("/");
    await expect(page.locator("#open")).toHaveAccessibleName(
      preferences.locale === "en" ? "Search ⌘ K" : "搜索 ⌘ K",
    );
    await page.locator("#open").click();
    const dialog = page.locator("#site-search");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(".close.search-esc")).toHaveAccessibleName(
      preferences.locale === "en" ? "Close with Esc" : "用 Esc 关闭",
    );
    await dialog.getByRole("searchbox").fill("momentum");
    await expect(
      dialog.locator("#results [role='option']").first(),
    ).toBeVisible();
    await expectNoAxeViolations(page, `${label} search dialog open`);
  });

  test(`axe: reading settings open passes in ${label}`, async ({ page }) => {
    await prepare(page, preferences);
    await page.goto("/");
    await page.locator("#reading-toggle").click();
    await expect(page.locator("#reading-panel")).toBeVisible();
    await expect(page.locator("#reading-title")).toHaveText(
      preferences.locale === "en" ? "Display settings" : "显示设置",
    );
    await expectNoAxeViolations(page, `${label} reading settings open`);
  });

  test(`axe: article reading settings open passes in ${label}`, async ({ page }) => {
    await prepare(page, preferences);
    await page.goto("/articles/gradient-descent/");
    await page.locator("#reading-toggle").click();
    await expect(page.locator("#reading-panel")).toBeVisible();
    await expect(page.locator("#reading-title")).toHaveText(
      preferences.locale === "en" ? "Reading settings" : "阅读设置",
    );
    await expectNoAxeViolations(page, `${label} article reading settings open`);
  });

  test(`axe: mobile navigation open passes in ${label}`, async ({ page }) => {
    test.skip(!mobile(page), "compact navigation is only rendered below 930px");
    await prepare(page, preferences);
    await page.goto("/articles/");
    await page.locator("#menu").click();
    await expect(page.locator("#menu")).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("#nav")).toBeVisible();
    await expectNoAxeViolations(page, `${label} mobile navigation open`);
  });
}
