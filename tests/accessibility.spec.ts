import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const DEV_ORIGIN = "http://127.0.0.1:4438";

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
    paths: [
      "/",
      "/archive/",
      "/articles/?category=machine-learning&tags=python",
      "/series/neural-optimization/",
    ],
  },
  {
    preferences: { theme: "light", locale: "zh-CN" },
    label: "light ZH",
    paths: ["/topics/", "/articles/llm-inference/", "/topics/categories/machine-learning/"],
  },
  {
    preferences: { theme: "dark", locale: "en" },
    label: "dark EN",
    paths: ["/series/", "/about/", "/articles/gradient-descent/", "/topics/tags/optimization/"],
  },
  {
    preferences: { theme: "dark", locale: "zh-CN" },
    label: "dark ZH",
    paths: ["/articles/", "/articles/reliable-agents/", "/topics/tags/llms/"],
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

function parseRgb(value: string): [number, number, number, number] {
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
  const match = value.match(/^rgba?\(([^)]+)\)$/i);
  if (!match) throw new Error(`Unsupported computed color: ${value}`);
  const parts = match[1]
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) {
    throw new Error(`Unsupported computed color: ${value}`);
  }
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}

function relativeLuminance(value: string) {
  const [r, g, b, alpha] = parseRgb(value);
  if (alpha !== 1) {
    throw new Error(`Expected an opaque color, received: ${value}`);
  }
  const channel = (component: number) => {
    const srgb = component / 255;
    return srgb <= 0.04045
      ? srgb / 12.92
      : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(foreground: string, background: string) {
  const foregroundLuminance = relativeLuminance(foreground);
  const backgroundLuminance = relativeLuminance(background);
  const lighter = Math.max(foregroundLuminance, backgroundLuminance);
  const darker = Math.min(foregroundLuminance, backgroundLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

function compositeOver(foreground: string, background: string): string {
  const [fr, fg, fb, fa] = parseRgb(foreground);
  const [br, bg, bb, ba] = parseRgb(background);
  const alpha = fa + ba * (1 - fa);
  const channel = (front: number, back: number) =>
    Math.round(((front * fa + back * ba * (1 - fa)) / alpha) * 100) / 100;
  return `rgb(${channel(fr, br)}, ${channel(fg, bg)}, ${channel(fb, bb)})`;
}

async function chooseTheme(page: Page, theme: "light" | "dark") {
  await page.locator("#theme").click();
  await page
    .locator(`#theme-options [role="option"][data-value="${theme}"]`)
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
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
    await expectNoAxeViolations(page, `${label} search dialog open empty`);
    await dialog.getByRole("searchbox").fill("momentum");
    await expect(
      dialog.locator("#results [role='option']").first(),
    ).toBeVisible();
    await expectNoAxeViolations(page, `${label} search dialog results`);
    await dialog.getByRole("searchbox").fill("zzzqqqxxx");
    await expect(dialog.locator("p[role='status']")).toHaveText(
      preferences.locale === "en" ? "No results" : "未找到结果",
    );
    await expect(dialog.locator("#results [role='option']")).toHaveCount(0);
    await expectNoAxeViolations(page, `${label} search dialog no results`);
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
    await page.keyboard.press("Escape");
    await expect(page.locator("#nav")).toBeHidden();
    await expect(page.locator("#menu")).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#menu")).toBeFocused();
    await expectNoAxeViolations(page, `${label} mobile navigation closed`);
  });

  test(`axe: series detail with completed chapters passes in ${label}`, async ({
    page,
  }) => {
    await prepare(page, preferences);
    await page.addInitScript(() => {
      localStorage.setItem(
        "sz:series-progress:v1",
        JSON.stringify({ "neural-optimization": ["gradient-descent"] }),
      );
    });
    await page.goto("/series/neural-optimization/");
    const chapters = page.locator("input[data-chapter-complete]");
    await expect(chapters).toHaveCount(2);
    await expect(chapters.first()).toBeChecked();
    await expect(chapters.nth(1)).not.toBeChecked();
    await expectNoAxeViolations(
      page,
      `${label} series detail with progress checked`,
    );
  });

  test(`axe: knowledge tree collapsed passes in ${label}`, async ({ page }) => {
    await prepare(page, preferences);
    await page.goto("/articles/");
    if (mobile(page)) {
      await page.locator("#sidebar-toggle").click();
      await expect(page.locator("#tree-drawer")).toBeVisible();
    }
    await page.locator("#tree-collapse-all").click();
    await expect(page.locator(".twisty").first()).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expectNoAxeViolations(page, `${label} knowledge tree collapsed`);
  });

  test(`axe: language menus open pass in ${label}`, async ({ page }) => {
    await prepare(page, preferences);
    await page.goto("/");
    await page.locator(".mast .language").click();
    await expect(page.locator("#language-options")).toBeVisible();
    await expectNoAxeViolations(page, `${label} topbar language menu open`);
    await page.keyboard.press("Escape");
    await expect(page.locator("#language-options")).toBeHidden();

    await page.locator("#open").click();
    await expect(page.locator("#site-search")).toBeVisible();
    await page.locator("#search-language").click();
    await expect(page.locator("#search-language-options")).toBeVisible();
    await expectNoAxeViolations(
      page,
      `${label} search dialog language menu open`,
    );
  });
}

test("axe: edge resize handles keep ARIA semantics and keyboard steps", async ({
  page,
}) => {
  test.skip(mobile(page), "edge handles render only above the 930px breakpoint");
  await prepare(page, { theme: "light", locale: "en" });

  await page.goto("/articles/");
  const section = page.locator(
    'main[data-layout-scope="articles"] [data-layout-edge="right"]',
  );
  await expect(section).toBeVisible();
  for (const [attribute, value] of [
    ["role", "separator"],
    ["aria-orientation", "vertical"],
    ["aria-valuemin", "620"],
    ["aria-valuemax", "1600"],
    ["aria-valuenow", "980"],
    ["aria-valuetext", "980px"],
  ] as const)
    await expect(section).toHaveAttribute(attribute, value);
  await expect(section).toHaveAccessibleName("Drag to resize content width");
  await section.focus();
  await page.keyboard.press("ArrowRight");
  await expect(section).toHaveAttribute("aria-valuenow", "1000");
  await page.keyboard.press("ArrowLeft");
  await expect(section).toHaveAttribute("aria-valuenow", "980");
  await page.keyboard.press("Home");
  await expect(section).toHaveAttribute("aria-valuenow", "620");
  await page.keyboard.press("End");
  await expect(section).toHaveAttribute("aria-valuenow", /.+/);
  const sectionMax = Number(await section.getAttribute("aria-valuenow"));
  expect(sectionMax).toBeGreaterThan(1000);
  expect(sectionMax).toBeLessThanOrEqual(1600);
  await expectNoAxeViolations(page, "section edge handle after keyboard use");

  await page.goto("/articles/gradient-descent/");
  const reader = page.locator('.reader-edge[data-layout-edge="right"]');
  await expect(reader).toBeVisible();
  for (const [attribute, value] of [
    ["role", "separator"],
    ["aria-orientation", "vertical"],
    ["aria-valuemin", "560"],
    ["aria-valuemax", "1080"],
    ["aria-valuenow", "740"],
    ["aria-valuetext", "740px"],
  ] as const)
    await expect(reader).toHaveAttribute(attribute, value);
  await expect(reader).toHaveAccessibleName("Drag to resize reading column");
  await reader.focus();
  await page.keyboard.press("ArrowRight");
  await expect(reader).toHaveAttribute("aria-valuenow", "760");
  await page.keyboard.press("ArrowLeft");
  await expect(reader).toHaveAttribute("aria-valuenow", "740");
  await page.keyboard.press("Home");
  await expect(reader).toHaveAttribute("aria-valuenow", "560");
  await expectNoAxeViolations(page, "reader edge handle after keyboard use");
});

test("axe: reader at full width with contents passes", async ({ page }) => {
  test.skip(mobile(page), "full width coverage runs on the desktop project");
  await prepare(page, { theme: "light", locale: "en" });
  await page.addInitScript(() => {
    localStorage.setItem(
      "sz:user-prefs:v1",
      JSON.stringify({
        version: 1,
        fontScale: 1,
        leading: 1.8,
        layouts: { reader: { width: "full", measure: 1080 } },
      }),
    );
  });
  await page.goto("/articles/gradient-descent/");
  await expect(page.locator("html")).toHaveAttribute("data-width", "full");
  await expect(page.locator(".reader aside.toc")).toBeVisible();
  await expect(page.locator(".prose .table-wrap")).toBeVisible();
  await expectNoAxeViolations(page, "reader full width");
});

test("axe: representative MDX components pass hydrated on a published article", async ({
  page,
}) => {
  await prepare(page, { theme: "light", locale: "en" });
  await page.goto("/articles/llm-inference/");
  const mermaid = page.locator(".mermaid-view");
  await mermaid.scrollIntoViewIfNeeded();
  await expect(mermaid.locator("svg").first()).toBeVisible({
    timeout: 20000,
  });
  const chart = page.locator(".chart");
  await chart.scrollIntoViewIfNeeded();
  await expect(chart.locator("canvas").first()).toBeVisible({
    timeout: 20000,
  });
  await expectNoAxeViolations(page, "published MDX components hydrated");
});

test("axe: full component showcase passes on the development server", async ({
  page,
}) => {
  await prepare(page, { theme: "dark", locale: "zh-CN" });
  await page.goto(`${DEV_ORIGIN}/dev/components/`);
  const mermaid = page.locator(".mermaid-view");
  await mermaid.scrollIntoViewIfNeeded();
  await expect(mermaid.locator("svg").first()).toBeVisible({
    timeout: 20000,
  });
  const chart = page.locator(".chart");
  await chart.scrollIntoViewIfNeeded();
  await expect(chart.locator("canvas").first()).toBeVisible({
    timeout: 20000,
  });
  const simulator = page.locator(".simulator");
  await simulator.scrollIntoViewIfNeeded();
  await expect(simulator).toBeVisible();
  await page.locator("details.studio-snippet").evaluateAll((items: HTMLDetailsElement[]) => {
    for (const item of items) item.open = true;
  });
  await expect(page.locator(".studio-copy").first()).toBeVisible();
  await expectNoAxeViolations(page, "development showcase components");
});

test("code tokens meet WCAG AA contrast in both themes", async ({ page }) => {
  for (const theme of ["light", "dark"] as const) {
    await prepare(page, { theme, locale: "en" });
    for (const path of [
      "/articles/gradient-descent/",
      "/articles/reliable-agents/",
    ]) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const spans = await page.locator(".astro-code").evaluateAll((blocks) =>
        blocks.flatMap((pre) => {
          const background = getComputedStyle(pre).backgroundColor;
          return [...pre.querySelectorAll("span")].map((span) => ({
            background,
            color: getComputedStyle(span).color,
            sample: (span.textContent ?? "").replace(/\s+/g, " ").slice(0, 32),
          }));
        }),
      );
      expect(spans.length, `${theme} ${path} code spans`).toBeGreaterThan(0);
      for (const { background, color, sample } of spans) {
        expect(
          contrastRatio(color, background),
          `${theme} ${path} "${sample}" ${color} on ${background}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

test("synthetic Shiki green token keeps contrast in light, dark and print", async ({
  page,
}) => {
  await prepare(page, { theme: "light", locale: "en" });
  await page.goto("/articles/gradient-descent/");
  await page.evaluate(() => {
    const code = document.querySelector(".astro-code code");
    if (!code) throw new Error("Expected a Shiki code block");
    code.insertAdjacentHTML(
      "beforeend",
      '<span id="synthetic-tag" style="color:#22863a;--shiki-dark:#85e89d">tag</span>',
    );
  });
  const tag = page.locator("#synthetic-tag");
  const resolved = () =>
    tag.evaluate((element) => ({
      color: getComputedStyle(element).color,
      background: getComputedStyle(element.closest("pre")!).backgroundColor,
    }));

  await expect(tag).toHaveCSS("color", "rgb(28, 116, 48)");
  const light = await resolved();
  expect(
    contrastRatio(light.color, light.background),
    `light ${light.color} on ${light.background}`,
  ).toBeGreaterThanOrEqual(4.5);

  await chooseTheme(page, "dark");
  await expect(tag).toHaveCSS("color", "rgb(133, 232, 157)");
  const dark = await resolved();
  expect(
    contrastRatio(dark.color, dark.background),
    `dark ${dark.color} on ${dark.background}`,
  ).toBeGreaterThanOrEqual(4.5);

  await page.emulateMedia({ media: "print" });
  await expect(tag).toHaveCSS("color", "rgb(0, 0, 0)");
  await page.emulateMedia({ media: null });
});

for (const { theme, locale, label, worstBackdrop } of [
  {
    theme: "light",
    locale: "en",
    label: "light EN",
    worstBackdrop: "rgb(0, 0, 0)",
  },
  {
    theme: "dark",
    locale: "zh-CN",
    label: "dark ZH",
    worstBackdrop: "rgb(255, 255, 255)",
  },
] as const) {
  test(`scrolled glass masthead passes axe and worst-case contrast over prose and code in ${label}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepare(page, { theme, locale });
    await page.goto("/articles/gradient-descent/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);

    // Park a code block underneath the translucent masthead so both prose and
    // code sit behind the scrolled glass while it is composited.
    await page.evaluate(() => {
      const pre = document.querySelector(".prose pre");
      if (!pre) throw new Error("Expected a code block on the reader page");
      const top = pre.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: top - 40, behavior: "instant" });
    });
    const mast = page.locator(".mast");
    await expect(mast).toHaveAttribute("data-scrolled", "true");
    const backdropFilter = await mast.evaluate(
      (el) => getComputedStyle(el).backdropFilter,
    );
    expect(backdropFilter).toContain("blur(10px)");
    expect(
      await page.evaluate(() => {
        const mastBox = document.querySelector(".mast")!.getBoundingClientRect();
        const preBox = document.querySelector(".prose pre")!.getBoundingClientRect();
        return preBox.top < mastBox.bottom && preBox.bottom > mastBox.top;
      }),
      "code block overlaps the scrolled masthead",
    ).toBe(true);

    await expectNoAxeViolations(page, `scrolled glass masthead over code ${label}`);

    const colors = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--muted)";
      document.body.append(probe);
      const muted = getComputedStyle(probe).color;
      probe.remove();
      return {
        mastBackground: getComputedStyle(document.querySelector(".mast")!).backgroundColor,
        brand: getComputedStyle(document.querySelector(".brand")!).color,
        navIdle: getComputedStyle(
          document.querySelector('#nav a:not([aria-current="page"])')!,
        ).color,
        navCurrent: getComputedStyle(
          document.querySelector('#nav a[aria-current="page"]')!,
        ).color,
        muted,
      };
    });

    const glassOverWorstCase = compositeOver(colors.mastBackground, worstBackdrop);
    for (const [name, foreground] of Object.entries({
      brand: colors.brand,
      "#nav a": colors.navIdle,
      '#nav a[aria-current="page"]': colors.navCurrent,
      "--muted": colors.muted,
    })) {
      const compositedText = compositeOver(foreground, glassOverWorstCase);
      const ratio = contrastRatio(compositedText, glassOverWorstCase);
      expect(
        ratio,
        `${label} ${name} (${foreground} -> ${compositedText}) on glass ${colors.mastBackground} over ${worstBackdrop} (${glassOverWorstCase})`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
}

for (const { preferences, label } of stateCombos) {
  test(`floating glass preserves contrast, opaque fallback and print paper in ${label}`, async ({
    page,
  }) => {
    await prepare(page, preferences);
    await page.goto("/articles/reliable-agents/");
    const related = page.locator("section.related > a");
    await expect(related).toHaveCount(1);
    await expect(related).toHaveCSS("backdrop-filter", "none");
    await page.goto("/articles/gradient-descent/");
    const colors = await page.evaluate(() => {
      const probe = document.createElement("span");
      document.body.append(probe);
      const read = (name: string) => {
        probe.style.color = `var(--${name})`;
        return getComputedStyle(probe).color;
      };
      const result = {
        glass: read("surface-floating-glass"),
        opaque: read("surface-elevated"),
        border: read("border-subtle"),
        foregrounds: ["ink", "muted", "accent", "border-control"].map(
          (name) => [name, read(name)] as const,
        ),
      };
      probe.remove();
      return result;
    });
    const light = preferences.theme === "light";
    expect(parseRgb(colors.glass)[3]).toBeCloseTo(light ? 0.92 : 0.91, 2);
    const background = compositeOver(
      colors.glass,
      light ? "rgb(0, 0, 0)" : "rgb(255, 255, 255)",
    );
    for (const [name, color] of colors.foregrounds) {
      expect(contrastRatio(color, background), `${label} --${name} on ${background}`)
        .toBeGreaterThanOrEqual(name === "border-control" ? 3 : 4.5);
    }
    for (const selector of [
      "main", ".prose", ".prose pre", ".katex-display", ".toc",
      "#knowledge-sidebar", ".branch-row",
    ]) {
      const nodes = page.locator(selector);
      expect(await nodes.count(), selector).toBeGreaterThan(0);
      expect(await nodes.evaluateAll((els) =>
        els.every((el) => getComputedStyle(el).backdropFilter === "none"),
      ), selector).toBe(true);
    }

    const panels = [
      ["#open", "#site-search"],
      ["#theme", "#theme-options"],
      ["#reading-toggle", "#reading-panel"],
    ];
    if (mobile(page)) panels.push(["#menu", ".mast nav.expanded"]);
    for (const [trigger, selector] of panels) {
      await page.locator(trigger).click();
      const panel = page.locator(selector);
      await expect(panel).toBeVisible();
      await expect(panel).toHaveCSS("background-color", colors.glass);
      await expect(panel).toHaveCSS("border-top-color", colors.border);
      await expect(panel).toHaveCSS("backdrop-filter", "blur(12px) saturate(1.12)");
      await expect.poll(() => panel.evaluate((el) => {
        const { left, top, right, bottom } = el.getBoundingClientRect();
        return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight &&
          el.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
      })).toBe(true);
      if (selector === "#reading-panel" || selector === ".mast nav.expanded") {
        const mast = page.locator(".mast");
        await expect(mast).toHaveCSS("backdrop-filter", "none");
        expect(await mast.evaluate((el) => getComputedStyle(el, "::before").backdropFilter))
          .toBe("blur(10px) saturate(1.15)");
      }
      if (selector !== ".mast nav.expanded") await page.keyboard.press("Escape");
    }

    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".mast")).toHaveCSS("backdrop-filter", "none");
    expect(parseRgb(await page.locator(".mast").evaluate((el) =>
      getComputedStyle(el).backgroundColor,
    ))).toEqual([255, 255, 255, 1]);
    for (const [, selector] of panels) {
      await expect(page.locator(selector)).toHaveCSS("backdrop-filter", "none");
      await expect(page.locator(selector)).toHaveCSS("background-color", "rgb(255, 255, 255)");
    }
    expect(await page.locator("#site-search").evaluate((el) =>
      getComputedStyle(el, "::backdrop").backdropFilter,
    )).toBe("none");

    // Simulate an engine ignoring only the progressive enhancement blocks.
    await page.emulateMedia({ media: "screen" });
    await page.evaluate(() => {
      function removeGlass(group: CSSStyleSheet | CSSGroupingRule) {
        for (let i = group.cssRules.length - 1; i >= 0; --i) {
          const rule = group.cssRules[i];
          if (rule instanceof CSSSupportsRule && rule.conditionText.includes("blur(12px)"))
            group.deleteRule(i);
          else if (rule instanceof CSSGroupingRule) removeGlass(rule);
        }
      }
      for (const sheet of document.styleSheets) removeGlass(sheet);
    });
    for (const [, selector] of panels) {
      await expect(page.locator(selector)).toHaveCSS("background-color", colors.opaque);
      await expect(page.locator(selector)).toHaveCSS("backdrop-filter", "none");
    }
  });
}
