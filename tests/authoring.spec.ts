import { test, expect, type Page } from "@playwright/test";
import { renderInlineMath } from "../src/lib/inline-math";

const DEV_ORIGIN = "http://127.0.0.1:4438";
const PREVIEW_ORIGIN = "http://127.0.0.1:4437";
const PUBLISHED_SLUGS = [
  "gradient-descent",
  "llm-inference",
  "reliable-agents",
  "training-dynamics",
];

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

test("component math escapes plain text and rejects malformed TeX", () => {
  expect(renderInlineMath("<b>\"rock & roll\"</b>'")).toBe("&lt;b&gt;&quot;rock &amp; roll&quot;&lt;/b&gt;&#39;");
  expect(renderInlineMath(String.raw`\$5, $100 or $200`)).toBe("$5, $100 or $200");
  expect(renderInlineMath("$$x$$, $ x$ and $y $")).toBe("$$x$$, $ x$ and $y $");
  const mixed = renderInlineMath("<i>$a$ & $b$</i>");
  expect(mixed.match(/class="katex"/g)).toHaveLength(2);
  expect(mixed).toMatch(/^&lt;i&gt;.* &amp; .*&lt;\/i&gt;$/);
  expect(() => renderInlineMath(String.raw`$\frac{1}$`)).toThrow(/KaTeX/);
});

test("published articles typeset the plateau metric, objectives and curvature intervals", async ({ page }) => {
  await page.goto("/articles/training-dynamics/");
  const metric = page.locator("#diagnose-a-plateau + p > .katex:has(.mfrac)");
  await expect(metric.locator(".mfrac")).toBeVisible();
  await expect(metric.locator("annotation")).toHaveText(
    String.raw`\frac{\|\Delta\theta_t\|}{\|\theta_t\|+\epsilon}`,
  );
  await expect(metric).not.toContainText("/");
  await expect(metric.locator("math")).not.toHaveAttribute("display", "block");
  for (const scale of [1, 1.3]) {
    await page.evaluate((size) => {
      document.documentElement.style.setProperty("--font-scale", String(size));
    }, scale);
    for (const media of ["screen", "print"] as const) {
      await page.emulateMedia({ media });
      expect(await metric.evaluate((el) => {
        const paragraph = el.parentElement!;
        const box = el.getBoundingClientRect();
        const bounds = paragraph.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el.nextSibling!);
        const lines = Array.from(range.getClientRects());
        return box.top >= bounds.top - 1 && box.bottom <= bounds.bottom + 1 &&
          box.left >= bounds.left - 1 && box.right <= bounds.right + 1 &&
          lines.every((line) => line.left >= box.right - 1 || line.top >= box.bottom - 1);
      })).toBe(true);
    }
  }
  await page.emulateMedia({ media: "screen" });

  await page.goto("/articles/gradient-descent/");
  const fractions = page.locator(".prose p .katex:has(.mfrac)");
  await expect(fractions.locator("annotation")).toHaveText([
    String.raw`f(x)=\frac{x^2}{2}`,
    String.raw`f(x)=\frac{ax^2}{2}`,
    String.raw`f(x)=\frac{(x^2-1)^2}{4}`,
  ]);
  await expect(page.locator(".table-wrap th[scope=row] .katex")).toHaveCount(5);
});

test("simulator stacks fractions without clipping at maximum text size", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("sz:user-prefs:v1", JSON.stringify({ version: 1, fontScale: 1.3 }));
  });
  await page.goto("/articles/gradient-descent/");
  const trigger = page.locator(".objective .select-trigger");
  await trigger.scrollIntoViewIfNeeded();
  await expect(page.locator("astro-island[ssr]")).toHaveCount(0);
  await expect(trigger).toHaveAccessibleDescription("Quadratic · x²/2");
  await expect(trigger.locator(".sim-frac")).toBeVisible();
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate((dark) => {
      document.documentElement.dataset.theme = dark ? "dark" : "light";
    }, width === 390);
    await trigger.click();
    const options = page.locator('.objective [role="option"]');
    await expect(options.locator(".sim-frac")).toHaveCount(2);
    await expect(options.last()).toHaveAccessibleName("Double well · (x² − 1)²/4");
    const controls = page.locator('.objective :is(.select-trigger, [role="option"])');
    expect(await controls.evaluateAll((items) => items.every((el) =>
      el.clientWidth >= el.scrollWidth && el.clientHeight >= el.scrollHeight &&
      el.getBoundingClientRect().height >= (el.matches("button") ? 44 : 36)
    ))).toBe(true);
    expect(await options.locator(".sim-frac").evaluateAll((items) => items.every((el) =>
      el.firstElementChild!.getBoundingClientRect().bottom <= el.lastElementChild!.getBoundingClientRect().top
    ))).toBe(true);
    await options.last().click();
    await expect(trigger.locator(".sim-frac")).toHaveText("(x² − 1)²/4");
    await expect(trigger).toHaveAccessibleDescription("Double well · (x² − 1)²/4");
  }
});

test.describe("development component showcase", () => {
  test("serves /dev/components/ only in development with noindex and every component", async ({
    page,
    request,
  }) => {
    const res = await request.get(`${DEV_ORIGIN}/dev/components/`);
    expect(res.status()).toBe(200);

    const response = await page.goto(`${DEV_ORIGIN}/dev/components/`);
    expect(response?.status()).toBe(200);
    await expect(page.locator('head meta[name="robots"]')).toHaveCount(1);
    await expect(page.locator('head meta[name="robots"]')).toHaveAttribute(
      "content",
      "noindex, nofollow",
    );

    // Pagefind defense in depth on the showcase wrapper.
    const showcaseRoot = page.locator("div.showcase[data-pagefind-ignore]");
    await expect(showcaseRoot).toBeVisible();

    // Single H1 and valid heading hierarchy inside main content (Astro's dev
    // toolbar renders its own shadow-DOM H1 elements outside main).
    const levels = await page
      .locator("#main-content h1, #main-content h2, #main-content h3, #main-content h4, #main-content h5, #main-content h6")
      .evaluateAll((els) => els.map((el) => Number(el.tagName[1])));
    expect(levels[0]).toBe(1);
    expect(levels.filter((l) => l === 1)).toHaveLength(1);
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]).toBeLessThanOrEqual(levels[i - 1] + 1);
    }

    // 1. Callout (all four types)
    for (const type of ["note", "tip", "warning", "concept"]) {
      await expect(page.locator(`.callout.${type}`)).toHaveCount(1);
      await expect(page.locator(`.callout.${type}`)).toBeVisible();
    }
    // 2. ConceptCard
    await expect(page.locator(".term", { hasText: "KV cache" })).toBeVisible();
    // 3. ComparisonTable
    await expect(page.locator("table caption")).toBeVisible();
    await expect(page.locator("table th[scope='col']")).toHaveCount(3);
    // 4. ArchitectureDiagram (horizontal on wide viewports, vertical on narrow)
    await expect(page.locator("svg.architecture:visible")).toHaveCount(1);
    // 5. MermaidDiagram (client:visible island)
    const mermaidView = page.locator(".mermaid-view");
    await mermaidView.scrollIntoViewIfNeeded();
    await expect(mermaidView.locator("svg").first()).toBeVisible({ timeout: 20000 });
    // 6. Chart (client:visible island)
    const chart = page.locator(".chart");
    await chart.scrollIntoViewIfNeeded();
    await expect(chart.locator("canvas").first()).toBeVisible({ timeout: 20000 });
    // 7. GradientDescentSimulator
    const simulator = page.locator(".simulator");
    await simulator.scrollIntoViewIfNeeded();
    await expect(simulator).toBeVisible();
    // 8. KnowledgeCheck (two instances)
    await expect(page.locator("fieldset[data-knowledge-check]")).toHaveCount(2);
    // References
    await expect(page.locator("section.references ol li")).toHaveCount(3);
    await expect(page.locator("section.references ol li a")).toHaveCount(2);
  });

  test("returns HTTP 404 for both /dev/components and /dev/components/ in production preview", async ({
    request,
  }) => {
    for (const path of ["/dev/components", "/dev/components/"]) {
      const response = await request.get(`${PREVIEW_ORIGIN}${path}`);
      expect(response.status(), path).toBe(404);
    }
  });

  test("keeps published sample articles free of KnowledgeCheck", async ({ page }) => {
    for (const slug of PUBLISHED_SLUGS) {
      const response = await page.goto(`${PREVIEW_ORIGIN}/articles/${slug}/`);
      expect(response?.status()).toBe(200);
      await expect(page.locator("[data-knowledge-check]")).toHaveCount(0);
      await expect(page.locator("fieldset.knowledge-check")).toHaveCount(0);
    }
  });

  test("has zero horizontal overflow at 390px and 1440px on /dev/components/", async ({
    page,
  }) => {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto(`${DEV_ORIGIN}/dev/components/`);
      await page.locator("details.studio-snippet").evaluateAll((items: HTMLDetailsElement[]) => {
        for (const item of items) item.open = true;
      });
      await expect(page.locator("#studio-components .studio-code:visible")).toHaveCount(8);
      // Scroll real figures into view so client:visible islands hydrate.
      await page.locator(".mermaid-view").scrollIntoViewIfNeeded();
      await expect(page.locator(".mermaid-view svg").first()).toBeVisible({
        timeout: 20000,
      });
      await page.locator(".chart").scrollIntoViewIfNeeded();
      await expect(page.locator(".chart-canvas canvas").first()).toBeVisible({
        timeout: 20000,
      });
      await page.locator(".simulator").scrollIntoViewIfNeeded();
      await expect(page.locator(".simulator svg").first()).toBeVisible();
      const metrics = await page.evaluate(() => ({
        docScroll: document.documentElement.scrollWidth,
        docClient: document.documentElement.clientWidth,
        bodyScroll: document.body.scrollWidth,
      }));
      expect(metrics.docScroll, `html overflow at ${width}px`).toBeLessThanOrEqual(
        metrics.docClient,
      );
      expect(metrics.bodyScroll, `body overflow at ${width}px`).toBeLessThanOrEqual(
        metrics.docClient,
      );
    }
  });
});

test.describe("KnowledgeCheck", () => {
  test("supports independent radio groups, unanswered/incorrect/correct polite status and hint", async ({
    page,
  }) => {
    await page.goto(`${DEV_ORIGIN}/dev/components/`);
    const first = page.locator("#kc-learning-rate-check");
    const second = page.locator("#kc-kv-cache-check");

    const firstRadios = first.locator('input[type="radio"]');
    const secondRadios = second.locator('input[type="radio"]');
    await expect(firstRadios.first()).toHaveAttribute("name", "kc-learning-rate-check");
    await expect(secondRadios.first()).toHaveAttribute("name", "kc-kv-cache-check");
    await expect(first).toHaveAttribute("data-pagefind-ignore", "");

    const firstStatus = first.locator(".kc-status");
    await expect(firstStatus).toHaveAttribute("role", "status");
    await expect(firstStatus).toHaveAttribute("aria-live", "polite");

    // Unanswered
    await first.locator(".kc-check").click();
    await expect(firstStatus).toContainText("Select an answer");
    await expect(firstStatus).toHaveAttribute("data-state", "unanswered");

    // Incorrect
    await first.locator(".kc-option").nth(0).click();
    await first.locator(".kc-check").click();
    await expect(firstStatus).toContainText("Not quite");
    await expect(firstStatus).toHaveAttribute("data-state", "incorrect");

    // Second group selection is independent and does not disturb the first.
    await second.locator(".kc-option").nth(1).click();
    await expect(secondRadios.nth(1)).toBeChecked();
    await expect(firstRadios.nth(0)).toBeChecked();
    await second.locator(".kc-check").click();
    await expect(second.locator(".kc-status")).toContainText("Correct");
    await expect(second.locator(".kc-status")).toHaveAttribute("data-state", "correct");
    await expect(firstStatus).toContainText("Not quite");

    // Correct on the first group
    await first.locator(".kc-option").nth(1).click();
    await first.locator(".kc-check").click();
    await expect(firstStatus).toContainText("Correct");
    await expect(firstStatus).toHaveAttribute("data-state", "correct");

    // Changing radio selection after grading resets feedback to unanswered.
    await first.locator(".kc-option").nth(0).click();
    await expect(first).toHaveAttribute("data-state", "unanswered");
    await expect(firstStatus).toHaveAttribute("data-state", "unanswered");
    await expect(firstStatus).toHaveText("");
    await first.locator(".kc-option").nth(1).click();
    await first.locator(".kc-check").click();
    await expect(firstStatus).toHaveAttribute("data-state", "correct");

    // JS-dependent controls are unhidden and enabled once initialized.
    await expect(first.locator(".kc-actions")).toBeVisible();
    await expect(first.locator(".kc-check")).toBeEnabled();
    await expect(firstStatus).toBeVisible();

    // Native hint disclosure
    const hint = first.locator("details.kc-hint");
    expect(await hint.evaluate((el: HTMLDetailsElement) => el.open)).toBe(false);
    await hint.locator("summary").click();
    expect(await hint.evaluate((el: HTMLDetailsElement) => el.open)).toBe(true);
    await expect(hint.locator(".kc-hint-body")).toBeVisible();
  });

  test("makes explanation readable without JavaScript", async ({ browser }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 1280, height: 900 },
    });
    try {
      const page = await context.newPage();
      const response = await page.goto(`${DEV_ORIGIN}/dev/components/`);
      expect(response?.status()).toBe(200);
      const first = page.locator("#kc-learning-rate-check");
      await expect(first.locator(".kc-question .katex .mfrac")).toBeVisible();
      await expect(first.locator(".kc-option-text .katex")).toHaveCount(3);
      await expect(first.getByRole("radio").first()).toHaveAccessibleName("A. η = 0.4");
      await expect(first.locator(".kc-hint-body .katex").first()).toBeAttached();
      await expect(first.locator(".kc-explanation-body .katex").first()).toBeAttached();
      // Without JS the Check button and live status stay hidden/disabled,
      // while native hint and explanation disclosures remain usable.
      await expect(first.locator(".kc-actions")).toBeHidden();
      await expect(first.locator(".kc-check")).toBeHidden();
      await expect(first.locator(".kc-check")).toBeDisabled();
      await expect(first.locator(".kc-status")).toBeHidden();

      const hint = first.locator("details.kc-hint");
      await hint.locator("summary").click();
      await expect(hint.locator(".kc-hint-body")).toBeVisible();

      const explanation = first.locator("details.kc-explanation");
      await expect(explanation.locator(".kc-explanation-body")).not.toBeVisible();
      await explanation.locator("summary").click();
      await expect(explanation.locator(".kc-explanation-body")).toBeVisible();
      await expect(explanation.locator(".kc-explanation-body")).toContainText(
        "contracts the distance to zero",
      );
    } finally {
      await context.close();
    }
  });

  test("preserves selected radio and original language across localechange", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem("locale", "en");
      } catch {}
    });
    await page.goto(`${DEV_ORIGIN}/dev/components/`);
    const first = page.locator("#kc-learning-rate-check");
    const questionText = await first.locator(".kc-question").textContent();

    await first.locator(".kc-option").nth(1).click();
    await first.locator(".kc-check").click();
    await expect(first.locator(".kc-status")).toHaveText("Correct! Well done.");

    await switchLanguage(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
    await expect(first.locator('input[type="radio"]').nth(1)).toBeChecked();
    await expect(first.locator(".kc-question")).toHaveAttribute("lang", "en");
    await expect(first.locator(".kc-question")).toHaveText(questionText ?? "");
    await expect(first.locator(".kc-options")).toHaveAttribute("lang", "en");
    await expect(first.locator(".kc-status")).toHaveText("回答正确，很好！");
    await expect(first.locator(".kc-status")).toHaveAttribute("lang", "zh-CN");
    await expect(first.locator("details.kc-hint summary")).toContainText("提示");
    await expect(first.locator(".kc-check")).toContainText("核对答案");

    // Selection also survives a check in the new locale and switching back.
    await first.locator(".kc-check").click();
    await expect(first.locator(".kc-status")).toHaveText("回答正确，很好！");
    await switchLanguage(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(first.locator('input[type="radio"]').nth(1)).toBeChecked();
    await expect(first.locator(".kc-status")).toHaveText("Correct! Well done.");
  });

  test("feedback text meets 4.5:1 contrast in correct and incorrect states across light and dark themes", async ({
    page,
  }) => {
    await page.goto(`${DEV_ORIGIN}/dev/components/`);
    const first = page.locator("#kc-learning-rate-check");

    const measureContrast = async () =>
      first.locator(".kc-status").evaluate((el) => {
        const parseRgb = (s: string) => {
          const m = s.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
          return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 };
        };
        const lum = (r: number, g: number, b: number) => {
          const f = (v: number) => {
            const c = v / 255;
            return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        };
        let node: Element | null = el;
        let bg = { r: 255, g: 255, b: 255, a: 1 };
        while (node) {
          const c = parseRgb(getComputedStyle(node).backgroundColor);
          if (c.a > 0) {
            bg = c;
            break;
          }
          node = node.parentElement;
        }
        const fg = parseRgb(getComputedStyle(el).color);
        const l1 = lum(fg.r, fg.g, fg.b);
        const l2 = lum(bg.r, bg.g, bg.b);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      });

    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => {
        document.documentElement.setAttribute("data-theme", t);
      }, theme);

      // Incorrect feedback state, then radio change resets to unanswered.
      await first.locator(".kc-option").nth(0).click();
      await first.locator(".kc-check").click();
      await expect(first.locator(".kc-status")).toHaveAttribute("data-state", "incorrect");
      const incorrectRatio = await measureContrast();
      expect(incorrectRatio, `${theme} incorrect contrast`).toBeGreaterThanOrEqual(4.5);

      await first.locator(".kc-option").nth(1).click();
      await expect(first.locator(".kc-status")).toHaveAttribute("data-state", "unanswered");

      // Correct feedback state, then radio change resets again.
      await first.locator(".kc-check").click();
      await expect(first.locator(".kc-status")).toHaveAttribute("data-state", "correct");
      const correctRatio = await measureContrast();
      expect(correctRatio, `${theme} correct contrast`).toBeGreaterThanOrEqual(4.5);

      await first.locator(".kc-option").nth(0).click();
      await expect(first.locator(".kc-status")).toHaveAttribute("data-state", "unanswered");
    }
  });

  test("print hides submit and feedback controls while printing question, options and closed explanation", async ({
    page,
  }) => {
    await page.goto(`${DEV_ORIGIN}/dev/components/`);
    const first = page.locator("#kc-learning-rate-check");
    const explanation = first.locator("details.kc-explanation");
    expect(await explanation.evaluate((el: HTMLDetailsElement) => el.open)).toBe(false);

    await page.emulateMedia({ media: "print" });
    try {
      await expect(first.locator(".kc-check")).toBeHidden();
      await expect(first.locator(".kc-actions")).toBeHidden();
      await expect(first.locator(".kc-status")).toBeHidden();
      await expect(first.locator(".kc-question")).toBeVisible();
      await expect(first.locator(".kc-option")).toHaveCount(3);
      for (const option of await first.locator(".kc-option").all()) {
        await expect(option).toBeVisible();
      }
      // Explanation is closed on screen, but print expands it cleanly.
      await expect(explanation.locator(".kc-explanation-body")).toBeVisible();
      await expect(explanation.locator(".kc-explanation-body")).toContainText(
        "contracts the distance to zero",
      );
      await expect(first.locator(".kc-disclosure-icon").first()).toBeHidden();
      await expect(first.locator(".kc-hint-body")).toHaveCSS("padding-left", "0px");
      await expect(explanation.locator(".kc-explanation-body")).toHaveCSS(
        "padding-left",
        "0px",
      );
    } finally {
      await page.emulateMedia({ media: "screen" });
    }
  });

  test("F13 starts quiet, prompts on empty check and never revives cleared status across localechange", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem("locale", "en");
      } catch {}
    });
    await page.goto(`${DEV_ORIGIN}/dev/components/`);
    const first = page.locator("#kc-learning-rate-check");
    const status = first.locator(".kc-status");
    const check = first.locator(".kc-check");
    await expect(check).toBeEnabled();
    await expect(status).toBeVisible();

    // Initial quiet state: empty, unprompted, transparent banner, no stray whitespace.
    await expect(status).toHaveAttribute("data-empty", "true");
    await expect(status).toHaveAttribute("data-prompted", "false");
    await expect(status).toHaveAttribute("data-state", "unanswered");
    expect(await status.evaluate((el) => el.textContent)).toBe("");
    await expect(status).toHaveText("");
    const quietStyle = await status.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        background: cs.backgroundColor,
        strayTextNodes: [...el.childNodes].filter(
          (node) =>
            node.nodeType === Node.TEXT_NODE && (node.textContent ?? "") !== "",
        ).length,
        iconCount: el.querySelectorAll(".kc-status-icon[aria-hidden='true']").length,
      };
    });
    expect(quietStyle.background).toBe("rgba(0, 0, 0, 0)");
    expect(quietStyle.strayTextNodes).toBe(0);
    expect(quietStyle.iconCount).toBe(2);

    // Disclosure chevrons exist and rotate when <details> opens (zero-JS native details).
    for (const disclosure of ["details.kc-hint", "details.kc-explanation"]) {
      const box = first.locator(disclosure);
      const icon = box.locator("summary .kc-disclosure-icon");
      await expect(icon).toHaveCount(1);
      await expect(icon).toHaveAttribute("aria-hidden", "true");
      await expect(icon.locator("svg")).toHaveCount(1);
      expect(await icon.evaluate((el) => getComputedStyle(el).transform)).toBe("none");
      await box.locator("summary").click();
      await expect.poll(() => icon.evaluate((el) => getComputedStyle(el).transform)).not.toBe("none");
      await box.locator("summary").click();
    }

    // Interactive targets stay >= 44px.
    for (const option of await first.locator(".kc-option").all()) {
      expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect((await check.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    // Empty Check click shows a warning banner with opaque semantic tokens.
    await check.click();
    await expect(status).toHaveAttribute("data-empty", "false");
    await expect(status).toHaveAttribute("data-prompted", "true");
    await expect(status).toHaveAttribute("data-state", "unanswered");
    await expect(status).toHaveText("Select an answer, then check it.");
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
      const banner = await status.evaluate((el) => {
        const cs = getComputedStyle(el);
        const probe = (token: string) => {
          const s = document.createElement("span");
          s.style.color = `var(${token})`;
          el.append(s);
          const value = getComputedStyle(s).color;
          s.remove();
          return value;
        };
        const parse = (v: string) => v.match(/[\d.]+/g)!.map(Number);
        const lum = (rgb: number[]) => {
          const f = (v: number) => {
            const c = v / 255;
            return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
        };
        const fg = parse(cs.color);
        const bg = parse(cs.backgroundColor);
        const l1 = lum(fg);
        const l2 = lum(bg);
        return {
          bg: cs.backgroundColor,
          color: cs.color,
          borderColor: cs.borderTopColor,
          bgAlpha: bg.length > 3 ? bg[3] : 1,
          warningBg: probe("--status-warning-bg"),
          warningInk: probe("--status-warning"),
          warningBorder: probe("--status-warning-border"),
          ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05),
        };
      });
      expect(banner.bgAlpha, `${theme} unanswered banner alpha`).toBe(1);
      expect(banner.bg).toBe(banner.warningBg);
      expect(banner.color).toBe(banner.warningInk);
      expect(banner.borderColor).toBe(banner.warningBorder);
      expect(banner.ratio).toBeGreaterThanOrEqual(4.5);
    }
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));

    // Prompted unanswered banner translates via dataset state, staying prompted.
    await switchLanguage(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
    await expect(status).toHaveText("请先选择一个答案，再核对结果。");
    await expect(status).toHaveAttribute("data-prompted", "true");
    await expect(status).toHaveAttribute("data-empty", "false");
    await switchLanguage(page);
    await expect(status).toHaveText("Select an answer, then check it.");

    // Grade an incorrect answer, then change radio to clear feedback.
    await first.locator(".kc-option").nth(0).click();
    await check.click();
    await expect(status).toHaveAttribute("data-state", "incorrect");
    await expect(status).toHaveAttribute("data-empty", "false");
    await expect(status).toContainText("Not quite");
    await first.locator(".kc-option").nth(2).click();
    await expect(status).toHaveAttribute("data-state", "unanswered");
    await expect(status).toHaveAttribute("data-empty", "true");
    await expect(status).toHaveAttribute("data-prompted", "false");
    expect(await status.evaluate((el) => el.textContent)).toBe("");
    expect(await status.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
      "rgba(0, 0, 0, 0)",
    );

    // localechange must NOT revive cleared text in either direction.
    await switchLanguage(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
    expect(await status.evaluate((el) => el.textContent)).toBe("");
    await expect(status).toHaveAttribute("data-empty", "true");
    await expect(status).toHaveAttribute("data-prompted", "false");
    await expect(status).toHaveAttribute("lang", "zh-CN");
    await switchLanguage(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    expect(await status.evaluate((el) => el.textContent)).toBe("");
    await expect(status).toHaveAttribute("data-empty", "true");
    await expect(status).toHaveAttribute("data-prompted", "false");
    await expect(first.locator('input[type="radio"]').nth(2)).toBeChecked();

    // Correct grading styles checked option and status with success tokens.
    await first.locator(".kc-option").nth(1).click();
    await check.click();
    await expect(status).toHaveAttribute("data-state", "correct");
    await expect(status).toHaveText("Correct! Well done.");
    const correctBanner = await status.evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.backgroundColor = "var(--status-success-bg)";
      el.append(probe);
      const expected = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { bg: getComputedStyle(el).backgroundColor, expected };
    });
    expect(correctBanner.bg).toBe(correctBanner.expected);
  });
});

test.describe("Authoring Studio", () => {
  test("links local drafts and preserves the eight component examples", async ({ page }) => {
    await page.goto(`${DEV_ORIGIN}/dev/components/`);
    const jump = page.locator("nav.studio-jump");
    await expect(jump).toHaveAccessibleName("Authoring Studio sections");
    for (const id of ["studio-drafts", "studio-workflow", "studio-components", "studio-checklist"]) {
      await expect(jump.locator(`a[href="#${id}"]`)).toBeVisible();
      await expect(page.locator(`#${id} > h2`)).toBeVisible();
    }
    const draft = page.locator(".studio-drafts li", { hasText: "Speculative Decoding Working Notes" });
    await expect(draft.locator("a")).toHaveAttribute("href", "/articles/speculative-decoding/");
    await expect(draft).toContainText(/Inference Experiments.*en.*1 min read/);
    await expect(draft.locator("code")).toHaveText("src/content/articles/speculative-decoding.md");
    await expect(page.locator("#studio-workflow ol li")).toHaveCount(4);
    await expect(page.locator("#studio-workflow .studio-code").first()).toContainText("pnpm new:article");
    await expect(page.locator("#studio-workflow .studio-code").last()).toContainText("draft: true");
    await expect(page.locator("#studio-checklist ul li").first()).toBeVisible();
    const examples = page.locator("#studio-components details.studio-snippet");
    await expect(examples).toHaveCount(8);
    for (const name of ["Callout", "ConceptCard", "ComparisonTable", "ArchitectureDiagram",
      "MermaidDiagram", "Chart", "GradientDescentSimulator", "KnowledgeCheck"]) {
      const snippet = examples.filter({ hasText: "<" + name });
      await expect(snippet.locator("pre.studio-code code")).toHaveCount(1);
      await expect(snippet.locator("[data-copy-snippet]")).toHaveCount(1);
    }
    await draft.locator("a").click();
    await expect(page.locator("#main-content h1")).toHaveText("Speculative Decoding Working Notes");
  });

  test("copies literal MDX, localizes feedback and rebinds after navigation", async ({ page }) => {
    await page.goto(`${DEV_ORIGIN}/dev/components/`);
    const snippet = page.locator("#studio-components details.studio-snippet").first();
    const copy = snippet.locator("[data-copy-snippet]");
    await snippet.locator("summary").click();
    await expect(copy).toHaveText("Copy");
    const source = await snippet.locator("code").textContent();
    await copy.click();
    await expect(copy).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(source);
    await switchLanguage(page);
    await expect(snippet.locator("summary")).toContainText("代码片段");
    await expect(copy).toHaveText("复制");
    await expect(snippet.locator("code")).toHaveText(source!);
    await page.locator(".studio-drafts a").first().click();
    await expect(page.locator(".showcase")).toHaveCount(0);
    await page.locator("footer [data-dev-studio-link]").click();
    await snippet.locator("summary").click();
    await copy.click();
    await expect(copy).toHaveText("已复制");
    await page.emulateMedia({ media: "print" });
    await expect(copy).toBeHidden();
    await expect(page.locator(".studio-jump")).toBeHidden();
  });

  test("keeps native snippets readable without JavaScript", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      await page.goto(`${DEV_ORIGIN}/dev/components/`);
      const snippet = page.locator("#studio-components details.studio-snippet").last();
      await snippet.locator("summary").click();
      await expect(snippet.locator("code")).toBeVisible();
      await expect(snippet.locator("code")).toContainText("<KnowledgeCheck");
      await expect(snippet.locator("[data-copy-snippet]")).toHaveAttribute("hidden", "");
    } finally {
      await context.close();
    }
  });

  test("footer entry wraps with the in-flow top control and stays out of production", async ({ page }) => {
    await page.goto(DEV_ORIGIN);
    const link = page.locator("footer nav [data-dev-studio-link]");
    await expect(link).toHaveAttribute("href", "/dev/components/");
    await expect(link).toHaveText("Authoring Studio");
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await link.scrollIntoViewIfNeeded();
      await expect(link).toBeVisible();
      await expect(page.locator("#back-to-top")).toBeHidden();
      await expect(page.locator("#back-to-top-footer")).toBeVisible();
      expect(await page.locator("footer nav").evaluate((nav) => {
        const boxes = Array.from(nav.children, (child) => child.getBoundingClientRect());
        return nav.scrollWidth <= nav.clientWidth &&
          boxes.every((box) => box.left >= 0 && box.right <= document.documentElement.clientWidth) &&
          boxes.some((box) => box.top >= boxes[0].bottom);
      })).toBe(true);
    }
    await switchLanguage(page);
    await expect(link).toHaveText("写作工作台");
    await page.goto(PREVIEW_ORIGIN);
    await expect(page.locator("[data-dev-studio-link]")).toHaveCount(0);
  });
});
