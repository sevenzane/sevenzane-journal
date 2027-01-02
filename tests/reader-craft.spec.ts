import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Locator, type Page } from "@playwright/test";

// F12 Track B — long-form reader craft: zero-jitter reader toolbar and code copy
// pills, rectangular hit targets, prose/TOC/chapter/related contracts,
// motion gating, print rules and the responsive axe sweep. Track A owns the
// markup, scripts and styles under src/; this suite only exercises them.
const DEV_ORIGIN = "http://127.0.0.1:4438";
const agents = "/articles/reliable-agents/";
const gradient = "/articles/gradient-descent/";
const training = "/articles/training-dynamics/";
const inference = "/articles/llm-inference/";
const showcase = DEV_ORIGIN + "/dev/components/";

const copyPath = "M9 9h11v12H9zM15 6V3H4v12h2";
const checkPath = "m5 12 4 4L19 6";
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] as const;
const widths = [320, 390, 931, 1280, 1440, 1728] as const;

type Locale = "en" | "zh-CN";
type Theme = "light" | "dark";
type Rect = {
  x: number;
  y: number;
  top: number;
  left: number;
  width: number;
  height: number;
};
type Matrix = {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  raw: string;
};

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

// Every test drives its own viewport sizes, so the mobile project would only
// duplicate the same passes.
test.skip(
  ({ viewport }) => (viewport?.width ?? 0) < 931,
  "the desktop project also drives the narrow viewport passes",
);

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
    // Start every fresh load from an unbookmarked, non-resumed state so the
    // toolbar and header stack have deterministic geometry.
    localStorage.removeItem("sz:bookmarks:v1");
    localStorage.removeItem("sz:reading-positions:v1");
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

async function probeStyle(page: Page, property: string, value: string) {
  return page.evaluate(
    ({ property, value }) => {
      const el = document.createElement("span");
      el.style.setProperty(property, value);
      document.body.append(el);
      const computed = getComputedStyle(el).getPropertyValue(property);
      el.remove();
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

function measureRects(locator: Locator): Promise<Rect[]> {
  return locator.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return {
        x: r.x,
        y: r.y,
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height,
      };
    }),
  );
}

function expectNoJitter(before: Rect[], after: Rect[], label: string) {
  expect(after, `${label}: button count`).toHaveLength(before.length);
  for (let i = 0; i < before.length; i++) {
    const b = before[i];
    const a = after[i];
    for (const key of ["width", "left", "top"] as const) {
      expect(
        Math.abs(a[key] - b[key]),
        `${label} button ${i} ${key} delta (${b[key].toFixed(2)} -> ${a[key].toFixed(2)})`,
      ).toBeLessThanOrEqual(1);
    }
  }
}

function expectToolbarRow(rects: Rect[], label: string) {
  expect(rects, label).toHaveLength(4);
  expect(
    new Set(rects.map((r) => r.top)).size,
    `${label}: single row tops = ${rects.map((r) => r.top).join(", ")}`,
  ).toBe(1);
  for (const [i, r] of rects.entries()) {
    expect(r.width, `${label} button ${i} width >= 44px`).toBeGreaterThanOrEqual(44);
    expect(r.height, `${label} button ${i} height >= 44px`).toBeGreaterThanOrEqual(
      44,
    );
  }
}

function transformOf(locator: Locator): Promise<Matrix> {
  return locator.evaluate((el) => {
    const raw = getComputedStyle(el).transform;
    const m = raw === "none" ? new DOMMatrix() : new DOMMatrix(raw);
    return { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f, raw };
  });
}

async function cornerHits(locator: Locator, inset: number) {
  return locator.evaluate(async (el, insetPx) => {
    el.scrollIntoView({ block: "center", behavior: "instant" });
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const r = el.getBoundingClientRect();
    const points: [string, number, number][] = [
      ["top-left", r.left + insetPx, r.top + insetPx],
      ["top-right", r.right - insetPx, r.top + insetPx],
      ["bottom-left", r.left + insetPx, r.bottom - insetPx],
      ["bottom-right", r.right - insetPx, r.bottom - insetPx],
      ["center", r.left + r.width / 2, r.top + r.height / 2],
    ];
    return points.map(([name, x, y]) => {
      const hit = document.elementFromPoint(x, y);
      const cls =
        hit && typeof hit.className === "string" && hit.className.trim()
          ? "." + hit.className.trim().split(/\s+/).join(".")
          : "";
      return {
        name,
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        ok: !!hit && (hit === el || el.contains(hit)),
        hit: hit
          ? `${hit.tagName.toLowerCase()}${hit.id ? "#" + hit.id : ""}${cls}`
          : "none",
      };
    });
  }, inset);
}

async function expectCornersHit(locator: Locator, inset: number, label: string) {
  const hits = await cornerHits(locator, inset);
  const misses = hits.filter((point) => !point.ok);
  expect(
    misses,
    `${label} uncovered points: ${misses
      .map((m) => `${m.name}(${m.x},${m.y}) -> ${m.hit}`)
      .join("; ")}`,
  ).toEqual([]);
}

function srgbLuminance(value: string): number {
  let channels: number[];
  if (value.startsWith("color(srgb")) {
    channels = value
      .slice(value.indexOf("(") + 1, -1)
      .replace(/^srgb\s+/, "")
      .split(/[\s/]+/)
      .filter(Boolean)
      .slice(0, 3)
      .map((n) => Number(n) * 255);
  } else {
    channels = (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  }
  const lin = channels.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(foreground: string, background: string) {
  const l1 = srgbLuminance(foreground);
  const l2 = srgbLuminance(background);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// ---------------------------------------------------------------------------
// 1. Zero-jitter toolbar and codebar states
// ---------------------------------------------------------------------------

test("reader toolbar copy and bookmark states never jitter at 1440px or 390px", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    const wide = viewport.width > 450;
    for (const locale of ["en", "zh-CN"] as const) {
      const label = `${viewport.width}px ${locale}`;
      await prepare(page, { locale, theme: "light" });
      await page.setViewportSize(viewport);
      await page.goto(agents);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.locator(".article-toolbar")).toBeVisible();
      await expect(page.locator(".resume-banner")).toBeHidden();
      await page.evaluate(() => {
        navigator.clipboard.writeText = async (text: string) => {
          document.body.dataset.copied = text;
        };
      });
      await settle(page);

      // Section 2/3 DOM contract: .copy-icons sits right before the live span,
      // and label updates must write to [aria-live], never overwrite the icons.
      const structure = await page.evaluate(() => {
        const describeCopy = (el: Element | null) => {
          if (!el) return null;
          const icons = el.querySelector<HTMLElement>(":scope > .copy-icons");
          const live = el.querySelector<HTMLElement>(":scope > [aria-live]");
          const svgs = icons ? [...icons.querySelectorAll("svg")] : [];
          return {
            iconsHidden: icons?.getAttribute("aria-hidden") ?? null,
            iconPaths: svgs.map((svg) => svg.querySelector("path")?.getAttribute("d")),
            iconsBeforeLive: icons?.nextElementSibling === live,
            hasLive: !!live && live.getAttribute("aria-live") === "polite",
            initialState: el.getAttribute("data-state"),
          };
        };
        return {
          markdown: describeCopy(document.querySelector('[data-copy="markdown"]')),
          citations: [...document.querySelectorAll("#citation-panel [data-copy]")].map(
            describeCopy,
          ),
        };
      });
      expect(structure.markdown, `${label} markdown structure`).toEqual({
        iconsHidden: "true",
        iconPaths: [copyPath, checkPath],
        iconsBeforeLive: true,
        hasLive: true,
        initialState: "idle",
      });
      expect(structure.citations, `${label} citation structure`).toHaveLength(2);
      for (const citation of structure.citations) {
        expect(citation).toMatchObject({
          iconsHidden: "true",
          iconPaths: [copyPath, checkPath],
          iconsBeforeLive: true,
          hasLive: true,
          initialState: "idle",
        });
      }

      // Section 5 container-query surface locks.
      if (wide) {
        const barStyle = await page.evaluate(() => {
          const toolbar = document.querySelector<HTMLElement>(".article-toolbar")!;
          const buttons = document.querySelector<HTMLElement>(".reader-buttons")!;
          const css = getComputedStyle(toolbar);
          const bcss = getComputedStyle(buttons);
          const probe = (prop: string, value: string) => {
            const s = document.createElement("span");
            s.style.setProperty(prop, value);
            document.body.append(s);
            const v = getComputedStyle(s).getPropertyValue(prop);
            s.remove();
            return v;
          };
          const first = getComputedStyle(
            document.querySelector<HTMLElement>(".article-toolbar .reader-buttons button")!,
          );
          const bookmarkMin = getComputedStyle(
            document.querySelector<HTMLElement>("[data-bookmark]")!,
          ).minWidth;
          const copyMin = getComputedStyle(
            document.querySelector<HTMLElement>('[data-copy="markdown"]')!,
          ).minWidth;
          return {
            borderBottom: css.borderBottomWidth,
            borderBottomColor: css.borderBottomColor,
            subtle: probe("border-top-color", "var(--border-subtle)"),
            surfaceSubtle: probe("background-color", "var(--surface-subtle)"),
            firstBg: first.backgroundColor,
            paddingTop: parseFloat(css.paddingTop),
            gap: parseFloat(bcss.columnGap),
            minHeight: first.minHeight,
            bookmarkMin: parseFloat(bookmarkMin),
            copyMin: parseFloat(copyMin),
            rootFont: parseFloat(getComputedStyle(document.documentElement).fontSize),
          };
        });
        expect(barStyle.borderBottom).toBe("1px");
        expect(barStyle.borderBottomColor).toBe(barStyle.subtle);
        expect(barStyle.firstBg).toBe(barStyle.surfaceSubtle);
        expect(barStyle.paddingTop).toBeCloseTo(0.35 * barStyle.rootFont, 0);
        expect(barStyle.gap).toBeCloseTo(0.45 * barStyle.rootFont, 0);
        expect(barStyle.minHeight).toBe("44px");
        expect(barStyle.bookmarkMin).toBeCloseTo(5.8 * barStyle.rootFont, 0);
        expect(barStyle.copyMin).toBeCloseTo(9.6 * barStyle.rootFont, 0);
      } else {
        const compact = await page.evaluate(() => {
          const minOf = (selector: string) =>
            getComputedStyle(document.querySelector<HTMLElement>(selector)!).minWidth;
          const iconsDisplay = getComputedStyle(
            document.querySelector<HTMLElement>(".reader-buttons .copy-icons")!,
          ).display;
          return {
            bookmark: parseFloat(minOf("[data-bookmark]")),
            markdown: parseFloat(minOf('[data-copy="markdown"]')),
            cite: parseFloat(minOf("[data-cite]")),
            print: parseFloat(minOf("[data-print]")),
            iconsDisplay,
            rowGap: getComputedStyle(
              document.querySelector<HTMLElement>(".reader-buttons")!,
            ).columnGap,
          };
        });
        expect(compact.bookmark).toBe(56);
        expect(compact.markdown).toBe(112);
        expect(compact.cite).toBe(44);
        expect(compact.print).toBe(44);
        expect(compact.iconsDisplay).toBe("none");
        expect(parseFloat(compact.rowGap)).toBe(0);
      }

      const buttons = page.locator(".reader-buttons button");
      await buttons.first().scrollIntoViewIfNeeded();
      await settle(page);
      const baseline = await measureRects(buttons);
      expectToolbarRow(baseline, `${label} baseline`);
      const idleIconShown = wide
        ? await page.locator('[data-copy="markdown"] .copy-icons svg').evaluateAll((svgs) =>
            svgs.map((svg) => {
              const cs = getComputedStyle(svg);
              return (
                cs.display !== "none" &&
                cs.visibility !== "hidden" &&
                Number(cs.opacity) > 0.95
              );
            }),
          )
        : [];
      if (wide) expect(idleIconShown).toEqual([true, false]);

      // Bookmark Save <-> Saved.
      const bookmark = page.locator("[data-bookmark]");
      await bookmark.click();
      await expect(bookmark).toHaveAttribute("aria-pressed", "true");
      await expect(bookmark).toHaveText(
        locale === "en" ? "Saved" : "已收藏",
      );
      await page.mouse.move(2, 2);
      await settle(page);
      expectToolbarRow(await measureRects(buttons), `${label} bookmarked`);
      expectNoJitter(
        baseline,
        await measureRects(buttons),
        `${label} bookmark on`,
      );
      if (wide) {
        expect(
          await bookmark.evaluate((el) => ({
            bg: getComputedStyle(el).backgroundColor,
            color: getComputedStyle(el).color,
          })),
        ).toEqual({
          bg: await probeStyle(page, "background-color", "var(--surface-selected)"),
          color: await tokenColor(page, "accent"),
        });
      }
      await bookmark.click();
      await expect(bookmark).toHaveAttribute("aria-pressed", "false");
      await expect(bookmark).toHaveText(locale === "en" ? "Save" : "收藏");
      await page.mouse.move(2, 2);
      await settle(page);
      expectNoJitter(
        baseline,
        await measureRects(buttons),
        `${label} bookmark off`,
      );

      // Markdown Copy -> Copied (hover may be on the button; border width is fixed).
      const copy = page.locator('[data-copy="markdown"]');
      await copy.click();
      await expect(copy).toHaveAttribute("data-state", "copied");
      await expect(copy).toHaveText(locale === "en" ? "Copied" : "已复制");
      expect((await page.locator("body").getAttribute("data-copied"))?.length ?? 0).toBeGreaterThan(0);
      await page.mouse.move(2, 2);
      await settle(page);
      expect(
        await copy.locator(".copy-icons svg").count(),
        `${label}: icons survive label update`,
      ).toBe(2);

      if (wide) {
        await settle(page);
        const shown = await copy
          .locator(".copy-icons svg")
          .evaluateAll((svgs) =>
            svgs.map((svg) => {
              const cs = getComputedStyle(svg);
              return (
                cs.display !== "none" &&
                cs.visibility !== "hidden" &&
                Number(cs.opacity) > 0.95
              );
            }),
          );
        expect(shown, `${label}: icons swap from copy to check`).toEqual([false, true]);
        const copiedStyle = await copy.evaluate((el) => ({
          bg: getComputedStyle(el).backgroundColor,
          color: getComputedStyle(el).color,
          border: getComputedStyle(el).borderTopColor,
        }));
        expect(copiedStyle, `${label}: semantic copied colors`).toEqual({
          bg: await probeStyle(page, "background-color", "var(--status-success-bg)"),
          border: await probeStyle(page, "border-top-color", "var(--status-success-border)"),
          color: await tokenColor(page, "status-success"),
        });
      }

      expectToolbarRow(await measureRects(buttons), `${label} copied`);
      expectNoJitter(baseline, await measureRects(buttons), `${label} copied`);

      // Citation buttons share the icon/label contract and reserved geometry.
      const cite = page.locator("[data-cite]");
      await cite.click();
      await expect(cite).toHaveAttribute("aria-expanded", "true");
      await expect(page.locator("#citation-panel")).toBeVisible();
      await settle(page);
      if (wide) {
        const citeExpanded = await cite.evaluate((el) => ({
          bg: getComputedStyle(el).backgroundColor,
          color: getComputedStyle(el).color,
        }));
        expect(citeExpanded).toEqual({
          bg: await probeStyle(page, "background-color", "var(--surface-selected)"),
          color: await tokenColor(page, "accent"),
        });
        await expectNoAxeViolations(page, `${label} citation panel open`);
      }

      const plainCopy = page.locator('#citation-panel [data-copy="plainText"]');
      await expect(plainCopy.locator("[aria-live]")).toHaveText(
        locale === "en" ? "Copy" : "复制",
      );
      if (wide) {
        const citationBox = await plainCopy.evaluate((el) => {
          const cs = getComputedStyle(el);
          return {
            minHeight: parseFloat(cs.minHeight),
            minWidth: parseFloat(cs.minWidth),
            rootFont: parseFloat(getComputedStyle(document.documentElement).fontSize),
          };
        });
        expect(citationBox.minHeight).toBeCloseTo(44, 1);
        expect(citationBox.minWidth).toBeCloseTo(5.4 * citationBox.rootFont, 0);
      }
      await plainCopy.click();
      await expect(plainCopy).toHaveAttribute("data-state", "copied");
      await expect(plainCopy.locator("[aria-live]")).toHaveText(
        locale === "en" ? "Copied" : "已复制",
      );
      await page.mouse.move(2, 2);
      await settle(page);
      expect(await plainCopy.locator(".copy-icons svg").count()).toBe(2);
      await fits(page);
      await page.keyboard.press("Escape");
      await expect(page.locator("#citation-panel")).toBeHidden();

      // The 1800ms timer returns the control to idle with identical geometry.
      await expect(copy).toHaveAttribute("data-state", "idle", { timeout: 5000 });
      await expect(copy).toHaveText(
        locale === "en" ? "Copy Markdown" : "复制 Markdown",
      );
      expectNoJitter(baseline, await measureRects(buttons), `${label} back to idle`);
    }
  }
});

test(".codebar Copy -> Copied holds <=1px delta and manual stays readable without overflow", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const width of [320, 390, 1440]) {
    for (const locale of ["en", "zh-CN"] as const) {
      const label = `codebar ${width}px ${locale}`;
      await prepare(page, { locale, theme: "light" });
      await page.setViewportSize({ width, height: width === 390 || width === 320 ? 844 : 900 });
      await page.goto(agents);
      const button = page.locator(".codebar button").first();
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute("data-state", "idle");
      await settle(page);

      // Section 4 / 7 DOM and rectangular hit-box contract.
      const anatomy = await button.evaluate((el) => {
        const pill = el.querySelector<HTMLElement>(":scope > .code-copy-pill");
        const svg = pill?.querySelector("svg") ?? null;
        const labelSpan = pill?.querySelector<HTMLElement>(".code-copy-label") ?? null;
        const textNodes = (node: Element) =>
          [...node.childNodes].filter(
            (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "",
          ).length;
        const cs = getComputedStyle(el);
        const pcs = pill ? getComputedStyle(pill) : null;
        return {
          hasPill: !!pill,
          buttonDirectText: textNodes(el),
          pillDirectText: pill ? textNodes(pill) : -1,
          pillChildren: pill ? [...pill.children].map((c) => c.tagName.toLowerCase()) : [],
          svgAttrs: svg
            ? {
                ariaHidden: svg.getAttribute("aria-hidden"),
                width: svg.getAttribute("width"),
                height: svg.getAttribute("height"),
                viewBox: svg.getAttribute("viewBox"),
                d: svg.querySelector("path")?.getAttribute("d"),
              }
            : null,
          hasLabel: !!labelSpan,
          labelText: labelSpan?.textContent ?? null,
          buttonBorderRadius: cs.borderRadius,
          buttonPadding: cs.padding,
          buttonBg: cs.backgroundColor,
          buttonBorderTopWidth: cs.borderTopWidth,
          buttonBorderLeftWidth: cs.borderLeftWidth,
          pillMinWidth: pcs ? parseFloat(pcs.minWidth) : 0,
          pillMinHeight: pcs ? parseFloat(pcs.minHeight) : 0,
          pillRadius: pcs?.borderRadius ?? null,
          rootFont: parseFloat(getComputedStyle(document.documentElement).fontSize),
          langClass: el.parentElement?.querySelector(".code-lang")?.tagName ?? null,
          langText: el.parentElement?.querySelector(".code-lang")?.textContent ?? null,
        };
      });
      expect(anatomy.hasPill).toBe(true);
      expect(anatomy.buttonDirectText, `${label}: zero extra text in button`).toBe(0);
      expect(anatomy.pillDirectText, `${label}: zero extra text in pill`).toBe(0);
      expect(anatomy.pillChildren).toEqual(["svg", "span"]);
      expect(anatomy.svgAttrs).toEqual({
        ariaHidden: "true",
        width: "14",
        height: "14",
        viewBox: "0 0 24 24",
        d: copyPath,
      });
      expect(anatomy.hasLabel).toBe(true);
      expect(anatomy.labelText).toBe(locale === "en" ? "Copy" : "复制");
      expect(anatomy.buttonBorderRadius).toBe("0px");
      expect(anatomy.buttonPadding).toBe("0px");
      expect(anatomy.buttonBg).toBe("rgba(0, 0, 0, 0)");
      expect(anatomy.buttonBorderTopWidth).toBe("0px");
      expect(anatomy.buttonBorderLeftWidth).toBe("0px");
      expect(anatomy.pillMinWidth).toBeCloseTo(5.5 * anatomy.rootFont, 0);
      expect(anatomy.pillMinHeight).toBe(30);
      expect(anatomy.pillRadius).toBe(
        await probeStyle(page, "border-top-left-radius", "var(--radius-control)"),
      );
      expect(anatomy.langText).toBe("python");

      // Keyboard focus draws its ring on the visual pill, not the hit-box.
      await focusWithRing(page, ".codebar button");
      const ring = await page.locator(".codebar .code-copy-pill").first().evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          width: cs.outlineWidth,
          style: cs.outlineStyle,
          color: cs.outlineColor,
          offset: cs.outlineOffset,
        };
      });
      expect(ring.width).toBe("2px");
      expect(ring.style).toBe("solid");
      expect(ring.offset).toBe("2px");
      expect(ring.color).toBe(await tokenColor(page, "accent"));

      // Copy -> Copied stays within 1px of idle width and position.
      await button.scrollIntoViewIfNeeded();
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      const idleBox = (await measureRects(button))[0];
      const idlePillBox = (await measureRects(page.locator(".codebar .code-copy-pill").first()))[0];
      await page.evaluate(() => {
        navigator.clipboard.writeText = async (text: string) => {
          document.body.dataset.copied = text;
        };
      });
      await button.click();
      await expect(button).toHaveAttribute("data-state", "copied");
      await expect(button).toHaveText(locale === "en" ? "Copied" : "已复制");
      await page.mouse.move(2, 2);
      await settle(page);
      expect(
        await button.locator("svg path").getAttribute("d"),
        `${label}: check icon path while copied`,
      ).toBe(checkPath);
      const copiedBox = (await measureRects(button))[0];
      const copiedPillBox = (await measureRects(page.locator(".codebar .code-copy-pill").first()))[0];
      expectNoJitter([idleBox], [copiedBox], `${label} Copy -> Copied button`);
      expectNoJitter([idlePillBox], [copiedPillBox], `${label} Copy -> Copied pill`);

      const copiedPillStyle = await button.evaluate((el) => {
        const pill = el.querySelector<HTMLElement>(".code-copy-pill")!;
        const cs = getComputedStyle(pill);
        return { bg: cs.backgroundColor, color: cs.color, border: cs.borderTopColor };
      });
      expect(copiedPillStyle.bg).toBe(
        await probeStyle(page, "background-color", "var(--status-success-bg)"),
      );
      expect(copiedPillStyle.color).toBe(await tokenColor(page, "status-success"));
      expect(
        contrastRatio(copiedPillStyle.color, copiedPillStyle.bg),
        `${label}: copied pill contrast`,
      ).toBeGreaterThanOrEqual(4.5);

      // Denied clipboard switches to the readable manual label without overflow.
      await page.evaluate(() => {
        navigator.clipboard.writeText = async () => {
          throw new DOMException("Denied", "NotAllowedError");
        };
      });
      await button.click();
      await expect(button).toHaveAttribute("data-state", "manual");
      const expectedManual = locale === "en" ? "Select code to copy" : "手动复制";
      await expect(button.locator(".code-copy-label")).toHaveText(expectedManual);
      expect(
        await button.locator("svg path").getAttribute("d"),
        `${label}: manual keeps copy icon path`,
      ).toBe(copyPath);

      const manualLayout = await button.evaluate((el) => {
        const pill = el.querySelector<HTMLElement>(".code-copy-pill")!;
        const labelSpan = el.querySelector<HTMLElement>(".code-copy-label")!;
        const bar = el.closest<HTMLElement>(".codebar")!;
        const prose = document.querySelector<HTMLElement>(".prose")!;
        const br = el.getBoundingClientRect();
        const pr = pill.getBoundingClientRect();
        const lr = labelSpan.getBoundingClientRect();
        const barR = bar.getBoundingClientRect();
        const proseR = prose.getBoundingClientRect();
        const pcs = getComputedStyle(pill);
        const lcs = getComputedStyle(labelSpan);
        return {
          buttonState: el.getAttribute("data-state"),
          bg: pcs.backgroundColor,
          color: lcs.color,
          pillColor: pcs.color,
          visibility: lcs.visibility,
          opacity: Number(lcs.opacity),
          labelHeight: lr.height,
          labelInPill:
            lr.left >= pr.left - 1 &&
            lr.right <= pr.right + 1 &&
            lr.top >= pr.top - 1 &&
            lr.bottom <= pr.bottom + 1,
          pillInButton: pr.left >= br.left - 1 && pr.right <= br.right + 1,
          pillInBar: pr.left >= barR.left - 1 && pr.right <= barR.right + 1,
          barInProse: barR.left >= proseR.left - 1 && barR.right <= proseR.right + 1,
          fitsPage:
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        };
      });
      expect(manualLayout.buttonState).toBe("manual");
      expect(manualLayout.visibility).toBe("visible");
      expect(manualLayout.opacity).toBe(1);
      expect(manualLayout.labelHeight).toBeGreaterThan(8);
      expect(manualLayout.labelInPill, `${label}: label inside pill`).toBe(true);
      expect(manualLayout.pillInButton, `${label}: pill inside button`).toBe(true);
      expect(manualLayout.pillInBar, `${label}: pill inside bar`).toBe(true);
      expect(manualLayout.barInProse, `${label}: bar inside prose`).toBe(true);
      expect(manualLayout.fitsPage, `${label}: no horizontal overflow`).toBe(true);
      expect(manualLayout.bg).toBe(
        await probeStyle(page, "background-color", "var(--status-warning-bg)"),
      );
      expect(manualLayout.color).toBe(await tokenColor(page, "status-warning"));
      expect(
        contrastRatio(manualLayout.color, manualLayout.bg),
        `${label}: manual pill contrast`,
      ).toBeGreaterThanOrEqual(4.5);
      await fits(page);
    }
  }
});

// ---------------------------------------------------------------------------
// 2. Rectangular 4-corner hit tests and mobile header height budget
// ---------------------------------------------------------------------------

test("codebar button and details.toc summary pass 4-corner hit tests and prose starts above 550px at 390px", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const locale of ["en", "zh-CN"] as const) {
    await prepare(page, { locale, theme: "light" });
    for (const path of [agents, gradient]) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(path);
      await expect(page.locator(".article-toolbar")).toBeVisible();
      await expect(page.locator(".resume-banner")).toBeHidden();
      await settle(page);
      const geometry = await page.evaluate(() => {
        window.scrollTo({ top: 0, behavior: "instant" });
        const proseTop = document.querySelector(".prose")!.getBoundingClientRect().top;
        const toc = getComputedStyle(document.querySelector("details.toc")!);
        const bar = getComputedStyle(document.querySelector(".article-toolbar")!);
        return {
          scrollY: window.scrollY,
          proseTop,
          tocMarginTop: parseFloat(toc.marginTop),
          tocMarginBottom: parseFloat(toc.marginBottom),
          tocPaddingBottom: parseFloat(toc.paddingBottom),
          barMarginBottom: parseFloat(bar.marginBottom),
          barPaddingTop: parseFloat(bar.paddingTop),
          barPaddingBottom: parseFloat(bar.paddingBottom),
        };
      });
      expect(geometry.scrollY, `${path} ${locale} at top`).toBe(0);
      expect(
        geometry.proseTop,
        `${path} ${locale} .prose top ${geometry.proseTop.toFixed(1)}px < 550px`,
      ).toBeLessThan(550);
      // Section 5 @media (max-width: 620px) locks that buy the header budget.
      expect(geometry.tocMarginTop).toBe(0);
      expect(geometry.tocMarginBottom).toBeCloseTo(5.6, 0);
      expect(geometry.tocPaddingBottom).toBe(0);
      expect(geometry.barMarginBottom).toBe(0);
      expect(geometry.barPaddingTop).toBe(0);
      expect(geometry.barPaddingBottom).toBe(0);
      await fits(page);
    }

    // 4-corner hit tests on .codebar button at 320, 390 and 1440.
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({
        width,
        height: width < 700 ? 844 : 900,
      });
      await page.goto(agents);
      const codeButton = page.locator(".codebar button").first();
      await expect(codeButton).toBeVisible();
      await expectCornersHit(
        codeButton,
        2,
        `.codebar button at ${width}px ${locale}`,
      );
    }

    // 4-corner hit tests on details.toc summary closed and open at 320 and 390.
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(gradient);
      const details = page.locator("details.toc");
      const summary = details.locator("summary");
      await expect(summary).toBeVisible();
      const chrome = await details.evaluate((el) => {
        const cs = getComputedStyle(el);
        const scs = getComputedStyle(el.querySelector("summary")!);
        const probe = document.createElement("span");
        probe.style.borderTopColor = "var(--border-subtle)";
        document.body.append(probe);
        const subtle = getComputedStyle(probe).borderTopColor;
        probe.remove();
        return {
          display: cs.display,
          position: cs.position,
          zIndex: cs.zIndex,
          borderRadius: cs.borderRadius,
          overflow: cs.overflow,
          borderTopWidth: cs.borderTopWidth,
          borderBottomWidth: cs.borderBottomWidth,
          borderTopColor: cs.borderTopColor,
          borderBottomColor: cs.borderBottomColor,
          subtle,
          summaryDisplay: scs.display,
          summaryRadius: scs.borderRadius,
        };
      });
      expect(chrome.display).toBe("block");
      expect(chrome.position).toBe("relative");
      expect(chrome.zIndex).toBe("1");
      expect(chrome.borderRadius).toBe("0px");
      expect(chrome.overflow).toBe("visible");
      expect(chrome.borderTopWidth).toBe("1px");
      expect(chrome.borderBottomWidth).toBe("1px");
      expect(chrome.borderTopColor).toBe(chrome.subtle);
      expect(chrome.borderBottomColor).toBe(chrome.subtle);
      expect(chrome.summaryDisplay).toBe("flex");
      expect(chrome.summaryRadius).toBe("0px");

      await expectCornersHit(
        summary,
        3,
        `details.toc summary closed at ${width}px ${locale}`,
      );
      await summary.click();
      await expect(details).toHaveAttribute("open", "");
      expect(
        await summary.boundingBox().then((b) => b?.height ?? 0),
      ).toBeGreaterThanOrEqual(44);
      await expectCornersHit(
        summary,
        3,
        `details.toc summary open at ${width}px ${locale}`,
      );
      const linkHeights = await details.locator("a").evaluateAll((links) =>
        links.map((link) => {
          const cs = getComputedStyle(link);
          return {
            height: link.getBoundingClientRect().height,
            minHeight: parseFloat(cs.minHeight),
          };
        }),
      );
      expect(linkHeights.length).toBeGreaterThan(0);
      for (const link of linkHeights) {
        expect(link.minHeight).toBeGreaterThanOrEqual(44);
        expect(link.height).toBeGreaterThanOrEqual(44);
      }
    }
  }
});

// ---------------------------------------------------------------------------
// 3. Typography, blocks, TOC chrome, motion locks and references
// ---------------------------------------------------------------------------

test("inline code, blockquote wash, link underlines, code frames and Shiki/cue layers match the spec", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const theme of ["light", "dark"] as const) {
    await prepare(page, { locale: "en", theme });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(agents);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(page.locator(".prose blockquote")).toBeVisible();
    await settle(page);

    // Inline code pill (section 6).
    const inlineCode = await page
      .locator(".prose :not(pre) > code")
      .first()
      .evaluate((el) => {
        const cs = getComputedStyle(el);
        const parentFont = parseFloat(getComputedStyle(el.parentElement!).fontSize);
        return {
          bg: cs.backgroundColor,
          borderWidth: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth],
          borderStyle: cs.borderTopStyle,
          borderColor: cs.borderTopColor,
          radius: cs.borderRadius,
          fontFamily: cs.fontFamily,
          fontRatio: parseFloat(cs.fontSize) / parentFont,
          overflowWrap: cs.overflowWrap,
          paddingLeft: parseFloat(cs.paddingLeft),
        };
      });
    expect(inlineCode.bg).toBe(await tokenColor(page, "surface-subtle"));
    expect(inlineCode.borderWidth).toEqual(["1px", "1px", "1px", "1px"]);
    expect(inlineCode.borderStyle).toBe("solid");
    expect(inlineCode.borderColor).toBe(await tokenColor(page, "border-subtle"));
    expect(inlineCode.radius).toBe("5px");
    expect(inlineCode.fontFamily).toContain("ui-monospace");
    expect(inlineCode.fontRatio).toBeCloseTo(0.84, 2);
    expect(inlineCode.overflowWrap).toBe("break-word");
    expect(inlineCode.paddingLeft).toBeGreaterThan(0);

    // Square-corner blockquote on the warm accent wash (section 6).
    const quote = await page.locator(".prose blockquote").first().evaluate((el) => {
      const cs = getComputedStyle(el);
      const first = el.firstElementChild ? getComputedStyle(el.firstElementChild) : null;
      const last = el.lastElementChild ? getComputedStyle(el.lastElementChild) : null;
      return {
        radius: cs.borderRadius,
        borderLeftWidth: cs.borderLeftWidth,
        borderLeftStyle: cs.borderLeftStyle,
        borderLeftColor: cs.borderLeftColor,
        bg: cs.backgroundColor,
        color: cs.color,
        fontStyle: cs.fontStyle,
        firstMarginTop: first?.marginTop ?? null,
        lastMarginBottom: last?.marginBottom ?? null,
        marginLeft: cs.marginLeft,
        marginRight: cs.marginRight,
      };
    });
    expect(quote.radius).toBe("0px");
    expect(quote.borderLeftWidth).toBe("3px");
    expect(quote.borderLeftStyle).toBe("solid");
    expect(quote.borderLeftColor).toBe(await tokenColor(page, "accent"));
    expect(quote.bg).toBe(
      await probeStyle(
        page,
        "background-color",
        "color-mix(in srgb, var(--accent-wash) 65%, var(--surface-subtle))",
      ),
    );
    expect(quote.color).toBe(await tokenColor(page, "ink"));
    expect(quote.fontStyle).toBe("italic");
    expect(quote.firstMarginTop).toBe("0px");
    expect(quote.lastMarginBottom).toBe("0px");
    expect(quote.marginLeft).toBe("0px");
    expect(quote.marginRight).toBe("0px");

    // Screen text-wrap pretty, and code + cue on reliable-agents (table + pre).
    const screenWrap = await page.locator(".prose p").first().evaluate((el) => ({
      shorthand: getComputedStyle(el).getPropertyValue("text-wrap"),
      style: getComputedStyle(el).getPropertyValue("text-wrap-style"),
    }));
    expect(
      screenWrap.shorthand === "pretty" || screenWrap.style === "pretty",
      `screen .prose p text-wrap should be pretty, got ${JSON.stringify(screenWrap)}`,
    ).toBe(true);
    await checkContinuationCue(page, ".prose pre");
    await checkContinuationCue(page, ".table-wrap");

    // Code frame chrome on agents' python block.
    await checkCodeFrame(page, theme);

    // #reading-progress bar locks (section 5).
    const progress = await page.locator("#reading-progress").evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        height: cs.height,
        backgroundImage: cs.backgroundImage,
        transformOrigin: cs.transformOrigin,
        boxShadow: cs.boxShadow,
        transitionDuration: cs.transitionDuration,
      };
    });
    expect(progress.height).toBe("2.5px");
    expect(progress.backgroundImage).toContain("linear-gradient");
    expect(parseFloat(progress.transformOrigin)).toBe(0);
    expect(progress.boxShadow).not.toBe("none");
    expect(progress.transitionDuration).toBe("0s");

    // .prose a underline + hover and .prose ul/ol list revert scoping via an
    // in-memory probe (published articles author no prose links).
    const linkProbe = await page.evaluate(async () => {
      const prose = document.querySelector<HTMLElement>(".prose")!;
      const box = document.createElement("div");
      box.setAttribute("data-pagefind-ignore", "");
      box.innerHTML =
        '<p><a href="https://example.org/paper">Underline probe link</a></p>' +
        "<ul><li>probe bullet</li></ul><ol><li>probe item</li></ol>";
      prose.append(box);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const a = box.querySelector("a")!;
      const cs = getComputedStyle(a);
      const probe = (prop: string, value: string) => {
        const s = document.createElement("span");
        s.style.setProperty(prop, value);
        document.body.append(s);
        const v = getComputedStyle(s).getPropertyValue(prop);
        s.remove();
        return v;
      };
      const fontSize = parseFloat(cs.fontSize);
      const rest = {
        decorationColor: cs.textDecorationColor,
        expectedDecoration: probe(
          "text-decoration-color",
          "color-mix(in srgb, var(--accent) 48%, transparent)",
        ),
        thickness: cs.textDecorationThickness,
        underlineOffset: parseFloat(cs.textUnderlineOffset),
        expectedOffset: 0.16 * fontSize,
        ulList: getComputedStyle(box.querySelector("ul")!).listStyleType,
        olList: getComputedStyle(box.querySelector("ol")!).listStyleType,
        ulPaddingLeft: parseFloat(getComputedStyle(box.querySelector("ul")!).paddingLeft),
        ulFontSize: parseFloat(getComputedStyle(box.querySelector("ul")!).fontSize),
      };
      box.id = "f12-link-probe";
      return rest;
    });
    expect(linkProbe.thickness).toBe("from-font");
    expect(linkProbe.decorationColor).toBe(linkProbe.expectedDecoration);
    expect(linkProbe.underlineOffset).toBeCloseTo(linkProbe.expectedOffset, 0);
    expect(linkProbe.ulList).not.toBe("none");
    expect(linkProbe.olList).not.toBe("none");
    expect(linkProbe.ulPaddingLeft).toBeCloseTo(1.35 * linkProbe.ulFontSize, 1);

    await page.locator("#f12-link-probe a").hover();
    await settle(page);
    const hoverLink = await page.locator("#f12-link-probe a").evaluate((el) => ({
      color: getComputedStyle(el).color,
      decoration: getComputedStyle(el).textDecorationColor,
    }));
    expect(hoverLink.color).toBe(await tokenColor(page, "accent-hover"));
    expect(hoverLink.decoration).toBe(await tokenColor(page, "accent"));
    expect(hoverLink.decoration).not.toBe(linkProbe.decorationColor);
    await page.mouse.move(2, 2);
    await page.evaluate(() => document.getElementById("f12-link-probe")?.remove());

    // KaTeX display continuation cue on an equation-bearing article.
    await page.goto(gradient);
    await page.locator(".prose .katex-display").first().waitFor({ state: "attached" });
    await checkContinuationCue(page, ".prose .katex-display");
  }

  // Link hover inside .references on the showcase (covers .references a rule).
  await prepare(page, { locale: "en", theme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(showcase);
  const refLink = page.locator(".references a").first();
  await refLink.scrollIntoViewIfNeeded();
  await refLink.hover();
  await settle(page);
  expect(
    await refLink.evaluate((el) => ({
      color: getComputedStyle(el).color,
      decoration: getComputedStyle(el).textDecorationColor,
      thickness: getComputedStyle(el).textDecorationThickness,
    })),
  ).toEqual({
    color: await tokenColor(page, "accent-hover"),
    decoration: await tokenColor(page, "accent"),
    thickness: "from-font",
  });
  await page.mouse.move(2, 2);

  // Inference page also keeps its pre cue intact in both themes.
  for (const theme of ["light", "dark"] as const) {
    await prepare(page, { locale: "en", theme });
    await page.goto(inference);
    await expect(page.locator(".codebar")).toHaveCount(0);
    await fits(page);
  }
});

async function checkContinuationCue(page: Page, selector: string) {
  const cue = await page.locator(selector).first().evaluate((el) => {
    const cs = getComputedStyle(el);
    const gradientLayers = cs.backgroundImage.match(/linear-gradient\(/g)?.length ?? 0;
    const sizes = cs.backgroundSize.split(",").map((s) => s.trim()).filter(Boolean);
    const repeats = cs.backgroundRepeat.split(",").map((s) => s.trim()).filter(Boolean);
    return {
      gradientLayers,
      attachments: cs.backgroundAttachment,
      repeats,
      sizeCount: sizes.length,
      overflowX: cs.overflowX,
    };
  });
  expect(cue.gradientLayers, `${selector} 4-layer cue gradients`).toBe(4);
  expect(cue.attachments, `${selector} local/local/scroll/scroll`).toBe(
    "local, local, scroll, scroll",
  );
  // CSSOM collapses a uniform list of repeats to the single keyword no-repeat.
  expect(cue.repeats.length === 1 || cue.repeats.length === 4).toBe(true);
  expect(cue.repeats.every((value) => value === "no-repeat")).toBe(true);
  expect(cue.sizeCount).toBe(4);

  if (selector === ".prose pre") {
    const surface = await page.locator(selector).first().evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.backgroundColor = "var(--cue-surface)";
      el.append(probe);
      const expected = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { bg: getComputedStyle(el).backgroundColor, expected };
    });
    expect(surface.bg, "pre background matches --cue-surface").toBe(surface.expected);
    const themeSurface =
      (await page.locator("html").getAttribute("data-theme")) === "dark"
        ? await page.locator(selector).first().evaluate((el) => {
            const probe = document.createElement("span");
            probe.style.backgroundColor = "var(--shiki-dark-bg)";
            el.append(probe);
            const v = getComputedStyle(probe).backgroundColor;
            probe.remove();
            return v;
          })
        : await tokenColor(page, "paper");
    expect(surface.bg, "pre --cue-surface token").toBe(themeSurface);
  }
}

async function checkCodeFrame(page: Page, theme: Theme) {
  await expect(page.locator(".codebar").first()).toBeVisible();
  const frame = await page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>(".codebar")!;
    const lang = bar.querySelector<HTMLElement>(".code-lang")!;
    const pre = bar.nextElementSibling as HTMLElement | null;
    const preEl =
      pre && pre.tagName === "PRE"
        ? pre
        : bar.parentElement!.querySelector<HTMLElement>("pre.astro-code")!;
    const bcs = getComputedStyle(bar);
    const lcs = getComputedStyle(lang);
    const pcs = getComputedStyle(preEl);
    const probe = (prop: string, value: string) => {
      const s = document.createElement("span");
      s.style.setProperty(prop, value);
      document.body.append(s);
      const v = getComputedStyle(s).getPropertyValue(prop);
      s.remove();
      return v;
    };
    // Verify the three low-contrast github-light overrides directly with probe spans.
    const shikiColors: Record<string, string> = {};
    for (const hex of ["#e36209", "#d73a49", "#22863a"]) {
      const span = document.createElement("span");
      // Literal attribute keeps color:#hex text so [style*="color:#hex" i] matches.
      span.setAttribute("style", `color:${hex}`);
      preEl.append(span);
      shikiColors[hex] = getComputedStyle(span).color;
      span.remove();
    }
    return {
      langIsFirst: bar.firstElementChild === lang,
      langText: lang.textContent,
      langBg: lcs.backgroundColor,
      langRadius: lcs.borderRadius,
      langFont: lcs.fontFamily,
      monoFont: probe("font-family", "var(--mono)"),
      barBg: bcs.backgroundColor,
      barBorderTopColor: bcs.borderTopColor,
      barBorderLeftColor: bcs.borderLeftColor,
      barBorderTopWidth: bcs.borderTopWidth,
      barTopLeftRadius: bcs.borderTopLeftRadius,
      barTopRightRadius: bcs.borderTopRightRadius,
      subtle: probe("border-top-color", "var(--border-subtle)"),
      surfaceSubtle: probe("background-color", "var(--surface-subtle)"),
      surfaceElevated: probe("background-color", "var(--surface-elevated)"),
      cardRadius: probe("border-top-left-radius", "var(--radius-card)"),
      preShadow: pcs.boxShadow,
      expectedShadow: probe("box-shadow", "var(--shadow-card)"),
      preLeftBorderColor: pcs.borderLeftColor,
      preBottomBorderColor: pcs.borderBottomColor,
      preBottomLeftRadius: pcs.borderBottomLeftRadius,
      preBottomRightRadius: pcs.borderBottomRightRadius,
      shikiColors,
    };
  });
  expect(frame.langIsFirst).toBe(true);
  expect(frame.langText).toBe("python");
  expect(frame.langBg).toBe(frame.surfaceElevated);
  expect(frame.langRadius).toBe("5px");
  expect(frame.langFont).toBe(frame.monoFont);
  expect(frame.barBg).toBe(frame.surfaceSubtle);
  expect(frame.barBorderTopWidth).toBe("1px");
  expect(frame.barBorderTopColor).toBe(frame.subtle);
  expect(frame.barBorderLeftColor).toBe(frame.subtle);
  expect(frame.barTopLeftRadius).toBe(frame.cardRadius);
  expect(frame.barTopRightRadius).toBe(frame.cardRadius);
  expect(frame.preShadow).toBe(frame.expectedShadow);
  expect(frame.preShadow).not.toBe("none");
  expect(frame.preLeftBorderColor).toBe(frame.subtle);
  expect(frame.preBottomBorderColor).toBe(frame.subtle);
  expect(frame.preBottomLeftRadius).toBe(frame.cardRadius);
  expect(frame.preBottomRightRadius).toBe(frame.cardRadius);

  if (theme === "light") {
    expect(frame.shikiColors["#e36209"], "shiki orange contrast override").toBe(
      "rgb(179, 71, 0)",
    );
    expect(frame.shikiColors["#d73a49"], "shiki red contrast override").toBe(
      "rgb(194, 37, 54)",
    );
    expect(frame.shikiColors["#22863a"], "shiki green contrast override").toBe(
      "rgb(28, 116, 48)",
    );
  }
}

test("aside.toc overscroll, eyebrow and neutral hover/active locks hold in both locales and themes", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const locale of ["en", "zh-CN"] as const) {
    for (const theme of ["light", "dark"] as const) {
      const label = `aside.toc ${locale} ${theme}`;
      await prepare(page, { locale, theme });
      await page.goto(gradient);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.locator("aside.toc")).toBeVisible();
      await settle(page);

      // Scroll a middle heading into view so a sibling row is inactive.
      await page.evaluate(() => {
        const headings = document.querySelectorAll(".prose h2[id]");
        headings[Math.min(1, headings.length - 1)].scrollIntoView({
          block: "start",
          behavior: "instant",
        });
      });
      await page.waitForTimeout(200);
      await expect(page.locator('aside.toc a[aria-current="location"]')).toHaveCount(1);

      const metrics = await page.evaluate(() => {
        const asideStyle = (el: HTMLElement, prop: string) =>
          getComputedStyle(el).getPropertyValue(prop);
        const probe = (prop: string, value: string) => {
          const el = document.createElement("span");
          el.style.setProperty(prop, value);
          document.body.append(el);
          const v = getComputedStyle(el).getPropertyValue(prop);
          el.remove();
          return v;
        };
        const aside = document.querySelector<HTMLElement>("aside.toc")!;
        const strong = aside.querySelector("strong")!;
        const scs = getComputedStyle(strong);
        const rootFont = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const activeEl = document.querySelector<HTMLElement>(
          'aside.toc a[aria-current="location"]',
        )!;
        const acs = getComputedStyle(activeEl);
        const firstA = aside.querySelector<HTMLElement>("a")!;
        const fcs = getComputedStyle(firstA);
        return {
          overscrollX: asideStyle(aside, "overscroll-behavior-x"),
          overscrollY: asideStyle(aside, "overscroll-behavior-y"),
          scrollbarWidth: asideStyle(aside, "scrollbar-width"),
          strongWeight: scs.fontWeight,
          strongColor: scs.color,
          muted: probe("color", "var(--muted)"),
          strongTransform: scs.textTransform,
          strongFont: parseFloat(scs.fontSize),
          strongTracking: parseFloat(scs.letterSpacing),
          rootFont,
          activeHasClass: activeEl.classList.contains("active"),
          activeColor: acs.color,
          accent: probe("color", "var(--accent)"),
          accentInk: probe("color", "var(--ink)"),
          activeWeight: acs.fontWeight,
          activeBorderLeft: acs.borderLeftColor,
          activeShadow: acs.boxShadow,
          accentBar: probe("box-shadow", "inset 2px 0 0 var(--accent)"),
          activeBg: acs.backgroundColor,
          restColor: fcs.color,
          restBorderLeft: fcs.borderLeftColor,
          line: probe("border-left-color", "var(--line)"),
          restBorderWidth: fcs.borderLeftWidth,
          restBg: fcs.backgroundColor,
          restFontSize: parseFloat(fcs.fontSize),
          restPaddingLeft: parseFloat(fcs.paddingLeft),
        };
      });
      expect(metrics.overscrollX).toBe("contain");
      expect(metrics.overscrollY).toBe("contain");
      expect(metrics.scrollbarWidth).toBe("thin");
      expect(metrics.strongWeight).toBe("650");
      expect(metrics.strongColor).toBe(metrics.muted);
      if (locale === "en") {
        expect(metrics.strongTransform).toBe("uppercase");
        expect(metrics.strongFont).toBeCloseTo(0.72 * metrics.rootFont, 1);
        expect(metrics.strongTracking).toBeCloseTo(0.11 * metrics.strongFont, 1);
      } else {
        expect(metrics.strongTransform).toBe("none");
        expect(metrics.strongFont).toBeCloseTo(0.76 * metrics.rootFont, 1);
        expect(metrics.strongTracking).toBeCloseTo(0.05 * metrics.strongFont, 1);
      }
      expect(metrics.activeHasClass).toBe(true);
      expect(metrics.activeColor).toBe(metrics.accent);
      expect(metrics.activeWeight).toBe("600");
      expect(metrics.activeBorderLeft).toBe("rgba(0, 0, 0, 0)");
      expect(metrics.activeShadow).toBe(metrics.accentBar);
      const alpha = Number(metrics.activeBg.match(/[\d.]+/g)?.[3]);
      expect(alpha, label).toBeGreaterThan(0);
      expect(alpha, label).toBeLessThanOrEqual(0.12);
      expect(metrics.restColor).toBe(metrics.muted);
      expect(metrics.restBorderLeft).toBe(metrics.line);
      expect(metrics.restBorderWidth).toBe("2px");
      expect(metrics.restBg).toBe("rgba(0, 0, 0, 0)");
      expect(metrics.restFontSize).toBeCloseTo(0.84 * metrics.rootFont, 1);
      expect(metrics.restPaddingLeft).toBeCloseTo(0.9 * metrics.rootFont, 1);

      // Hover an inactive link without scrolling (the sticky rail is in view).
      const hoverTarget = page
        .locator('aside.toc a:not(.active):not([aria-current="location"])')
        .first();
      const box = (await hoverTarget.boundingBox())!;
      expect(box.height).toBeGreaterThan(0);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await settle(page);
      const hover = await page.evaluate(
        (accent) => {
          const probe = (prop: string, value: string) => {
            const el = document.createElement("span");
            el.style.setProperty(prop, value);
            document.body.append(el);
            const v = getComputedStyle(el).getPropertyValue(prop);
            el.remove();
            return v;
          };
          const hovered = [...document.querySelectorAll<HTMLElement>("aside.toc a")].find(
            (a) => a.matches(":hover"),
          );
          if (!hovered) return { hovered: false, color: "", ink: "", border: "", bg: "", accent };
          const cs = getComputedStyle(hovered);
          return {
            hovered: true,
            color: cs.color,
            ink: probe("color", "var(--ink)"),
            border: cs.borderLeftColor,
            control: probe("border-left-color", "var(--border-control)"),
            bg: cs.backgroundColor,
            accent,
          };
        },
        metrics.accent,
      );
      expect(hover.hovered, `${label}: inactive row reached hover`).toBe(true);
      expect(hover.color, `${label}: neutral ink hover`).toBe(hover.ink);
      expect(hover.border, `${label}: control-grade border`).toBe(hover.control);
      expect(hover.bg, `${label}: transparent hover background`).toBe("rgba(0, 0, 0, 0)");
      expect(hover.color).not.toBe(metrics.accent);
      await page.mouse.move(2, 2);
    }
  }
});

test("sticky TOC follows headings locally and pauses after a wheel event", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(gradient);
  await settle(page);
  const toc = page.locator("aside.toc");
  const active = toc.locator('a[aria-current="location"]');
  await toc.evaluate((rail) => { rail.style.maxHeight = "84px"; });
  const goToHeading = async (id: string) => {
    const position = await page.locator(".prose #" + id).evaluate((heading) => {
      window.scrollTo({ top: scrollY + heading.getBoundingClientRect().top - 96, behavior: "instant" });
      return scrollY;
    });
    await expect(active).toHaveAttribute("href", "#" + id);
    expect(await page.evaluate(() => scrollY)).toBe(position);
  };
  const railTop = () => toc.evaluate((rail) => rail.scrollTop);
  expect(await railTop()).toBe(0);
  await expect(toc.locator('a[href="#experiment"]')).not.toBeInViewport();
  await goToHeading("experiment");
  await expect(active).toBeInViewport({ ratio: 1 });
  const scrolled = await railTop();
  expect(scrolled).toBeGreaterThan(0);
  await toc.dispatchEvent("wheel", { deltaY: 10 });
  await goToHeading("the-update-rule");
  expect(await railTop()).toBe(scrolled);
  await expect(active).not.toBeInViewport();
});

test("details.toc chevron rotates 90 -> 270 degrees and stays instant under reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepare(page, { locale: "en", theme: "light" });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(gradient);
  const details = page.locator("details.toc");
  const summary = details.locator("summary");
  const chevron = details.locator("summary .toc-chevron");
  await expect(summary).toBeVisible();
  await expect(summary.locator(":scope > span")).toHaveCount(2);
  await expect(summary.locator(":scope > span").first()).toHaveText("On this page");
  await expect(chevron).toHaveAttribute("aria-hidden", "true");
  await expect(chevron.locator("svg")).toHaveCount(1);

  const angle = () =>
    transformOf(chevron).then((m) => {
      const deg = (Math.atan2(m.b, m.a) * 180) / Math.PI;
      return (deg + 360) % 360;
    });
  const nearAngle = async (expected: number) => {
    const value = await angle();
    return Math.abs(((value - expected + 540) % 360) - 180);
  };

  await expect(summary).toBeVisible();
  expect(await angle()).toBeCloseTo(90, 0);
  await summary.click();
  await expect(details).toHaveAttribute("open", "");
  await settle(page);
  await expect.poll(() => nearAngle(270)).toBeLessThan(1);
  await summary.click();
  await expect(details).not.toHaveAttribute("open", "");
  await settle(page);
  await expect.poll(() => nearAngle(90)).toBeLessThan(1);

  // Reduced motion: rotation is retained and settles without a visible transition.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => {
    document.querySelector<HTMLDetailsElement>("details.toc")!.open = false;
  });
  await expect.poll(() => nearAngle(90)).toBeLessThan(1);
  const openAfterTwoFrames = await page.evaluate(async () => {
    const el = document.querySelector<HTMLDetailsElement>("details.toc")!;
    el.open = true;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const m = new DOMMatrix(getComputedStyle(el.querySelector(".toc-chevron")!).transform);
    const deg = ((Math.atan2(m.b, m.a) * 180) / Math.PI + 360) % 360;
    return deg;
  });
  expect(openAfterTwoFrames).toBeGreaterThan(269);
  expect(openAfterTwoFrames).toBeLessThan(271);

  // Language switch updates the summary label without touching the chevron.
  await switchLanguage(page);
  await expect(summary.locator(":scope > span").first()).toHaveText("本页目录");
});

test("references on dev /dev/components/ render a hairline divider and tabular-mono [1] counter grid", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page, { locale: "en", theme: "light" });
  const response = await page.goto(showcase);
  expect(response?.status()).toBe(200);

  const section = page.locator("section.references");
  const items = section.locator("ol > li");
  await expect(section).toBeVisible();
  await expect(items).toHaveCount(3);

  const report = await section.evaluate((el) => {
    const probe = (prop: string, value: string) => {
      const s = document.createElement("span");
      s.style.setProperty(prop, value);
      document.body.append(s);
      const v = getComputedStyle(s).getPropertyValue(prop);
      s.remove();
      return v;
    };
    const cs = getComputedStyle(el);
    const rootFont = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return {
      borderTopWidth: cs.borderTopWidth,
      borderTopStyle: cs.borderTopStyle,
      borderTopColor: cs.borderTopColor,
      rootFont,
      mono: probe("font-family", "var(--mono)"),
      items: [...el.querySelectorAll<HTMLElement>("ol > li")].map((li) => {
        const lcs = getComputedStyle(li);
        const before = getComputedStyle(li, "::before");
        return {
          listStyle: lcs.listStyleType,
          display: lcs.display,
          columns: lcs.gridTemplateColumns.split(/\s+/).filter(Boolean).map((part) => parseFloat(part)),
          firstChildOffset:
            li.firstElementChild
              ? li.firstElementChild.getBoundingClientRect().left -
                li.getBoundingClientRect().left
              : null,
          beforeContent: before.content,
          beforeFont: before.fontFamily,
          beforeVariant: before.fontVariantNumeric,
          counterIncrement: lcs.counterIncrement,
        };
      }),
      counterReset: getComputedStyle(el.querySelector("ol")!).counterReset,
    };
  });

  expect(report.borderTopWidth).toBe("1px");
  expect(report.borderTopStyle).toBe("solid");
  expect(report.borderTopColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(report.counterReset).not.toBe("none");
  for (const [index, item] of report.items.entries()) {
    expect(item.listStyle, `reference ${index + 1} suppresses native marker`).toBe("none");
    expect(item.display).toBe("grid");
    expect(item.columns).toHaveLength(2);
    expect(item.columns[0]).toBeCloseTo(2.25 * report.rootFont, 0);
    expect(item.counterIncrement).not.toBe("none");
    // Chromium serializes computed content with counter() tokens intact; check
    // the [ ... ] format here and the painted numbers via DOMSnapshot below.
    expect(item.beforeContent).toContain("[");
    expect(item.beforeContent).toContain("]");
    expect(item.beforeContent).toContain("counter(");
    expect(item.beforeFont).toBe(report.mono);
    expect(item.beforeVariant).toContain("tabular-nums");
    if (item.firstChildOffset !== null)
      expect(item.firstChildOffset).toBeCloseTo(2.25 * report.rootFont, 0);
  }

  // Painted text runs from Chromium's layout snapshot prove [1], [2], [3] render.
  const session = await page.context().newCDPSession(page);
  const snapshot = await session.send("DOMSnapshot.captureSnapshot", {
    computedStyles: [],
  });
  await session.detach();
  const doc = snapshot.documents[0];
  const painted = (doc.layout.text ?? [])
    .map((index: number) => snapshot.strings[index])
    .filter((value: string | undefined): value is string => !!value)
    .join("");
  for (let i = 1; i <= 3; i++) {
    expect(painted, `rendered reference marker [${i}]`).toContain(`[${i}]`);
  }
  await fits(page);
});

// ---------------------------------------------------------------------------
// 4. Chapters and related cards: layout, direct children and motion gating
// ---------------------------------------------------------------------------

test(".chapters :only-child spans both tracks, two neighbors use 2-col and <=560px stacks 1-col", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page, { locale: "en", theme: "light" });

  // Lone next neighbor on part 1 of the series.
  await page.goto(gradient);
  const chapters = page.locator("nav.chapters");
  await expect(chapters).toHaveCount(1);
  await expect(chapters).toHaveAttribute("data-pagefind-ignore", "");
  await expect(chapters).toHaveAttribute("aria-label", "Chapters");
  await expect(chapters.locator("a")).toHaveCount(1);
  const onlyNext = chapters.locator("a:only-child");
  await expect(onlyNext).toHaveAttribute("rel", "next");
  await expect(onlyNext).toHaveAttribute("href", "/articles/training-dynamics/");
  await expect(onlyNext.locator(".chapter-kicker")).toHaveText("Next");
  await expect(onlyNext.locator("strong.chapter-title")).toHaveText(
    "Training Dynamics and Learning Rate Schedules",
  );
  await expect(onlyNext.locator("strong.chapter-title")).toHaveAttribute("lang", "en");
  await expect(onlyNext.locator("br")).toHaveCount(0);
  expect(
    await onlyNext.locator(".chapter-kicker").evaluate((el) =>
      [...el.children].map((c) => c.tagName.toLowerCase()),
    ),
  ).toEqual(["span", "svg"]);

  const loneGrid = await chapters.evaluate((el) => {
    const cs = getComputedStyle(el);
    const a = el.querySelector<HTMLElement>("a:only-child")!;
    const tracks = cs.gridTemplateColumns.split(/\s+/).filter(Boolean).map((part) => parseFloat(part));
    const gap = parseFloat(cs.columnGap);
    const rootFont = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return {
      display: cs.display,
      tracks,
      gap,
      rootFont,
      gridColumn: getComputedStyle(a).gridColumn,
      colStart: getComputedStyle(a).gridColumnStart,
      colEnd: getComputedStyle(a).gridColumnEnd,
      aWidth: a.getBoundingClientRect().width,
      radius: getComputedStyle(a).borderRadius,
      cardRadius: (() => {
        const s = document.createElement("div");
        s.style.borderRadius = "var(--radius-card)";
        document.body.append(s);
        const v = getComputedStyle(s).borderRadius;
        s.remove();
        return v;
      })(),
    };
  });
  expect(loneGrid.display).toBe("grid");
  expect(loneGrid.tracks).toHaveLength(2);
  expect(loneGrid.gap).toBeCloseTo(0.9 * loneGrid.rootFont, 0);
  expect(loneGrid.colStart).toBe("1");
  expect(loneGrid.colEnd).toBe("-1");
  expect(loneGrid.aWidth).toBeCloseTo(
    loneGrid.tracks[0] + loneGrid.tracks[1] + loneGrid.gap,
    0,
  );
  expect(loneGrid.radius).toBe(loneGrid.cardRadius);

  // Live locale swap drives nextLabel -> 下一章 via data-zh.
  await switchLanguage(page);
  await expect(chapters).toHaveAttribute("aria-label", "章节导航");
  await expect(onlyNext.locator(".chapter-kicker")).toHaveText("下一章");

  // Lone prev neighbor on part 2 of the series, plus a temporary second card
  // to exercise the two-neighbor grid placement across the 560px boundary.
  for (const width of [1440, 561, 560, 390, 320]) {
    await prepare(page, { locale: "en", theme: "light" });
    await page.setViewportSize({ width, height: width > 560 ? 900 : 844 });
    await page.goto(training);
    const nav = page.locator("nav.chapters");
    await expect(nav.locator("a")).toHaveCount(1);
    await expect(nav.locator("a:only-child")).toHaveAttribute("rel", "prev");
    await expect(nav.locator(".chapter-kicker")).toHaveText("Previous");
    expect(
      await nav.locator(".chapter-kicker").evaluate((el) =>
        [...el.children].map((c) => c.tagName.toLowerCase()),
      ),
    ).toEqual(["svg", "span"]);

    // Lone prev also spans the whole two-track grid on desktop.
    if (width > 560) {
      const lonePrev = await nav.evaluate((el) => {
        const cs = getComputedStyle(el);
        const a = el.querySelector<HTMLElement>("a:only-child")!;
        return {
          tracks: cs.gridTemplateColumns.split(/\s+/).filter(Boolean).map((part) => parseFloat(part)),
          colStart: getComputedStyle(a).gridColumnStart,
          colEnd: getComputedStyle(a).gridColumnEnd,
        };
      });
      expect(lonePrev.tracks).toHaveLength(2);
      expect(lonePrev.colStart).toBe("1");
      expect(lonePrev.colEnd).toBe("-1");
    }

    const pair = await nav.evaluate((el) => {
      const prev = el.querySelector<HTMLElement>('a[rel="prev"]')!;
      const clone = prev.cloneNode(true) as HTMLElement;
      clone.setAttribute("rel", "next");
      el.append(clone);
      const navRect = el.getBoundingClientRect();
      const prevRect = prev.getBoundingClientRect();
      const nextRect = clone.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const gap = parseFloat(cs.columnGap);
      const tracks = cs.gridTemplateColumns.split(/\s+/).filter(Boolean).map((part) => parseFloat(part));
      return {
        tracks,
        gap,
        prev: { left: prevRect.left, right: prevRect.right, top: prevRect.top, bottom: prevRect.bottom, width: prevRect.width },
        next: { left: nextRect.left, right: nextRect.right, top: nextRect.top, bottom: nextRect.bottom, width: nextRect.width },
        prevAlign: getComputedStyle(prev).textAlign,
        nextAlign: getComputedStyle(clone).textAlign,
        navLeft: navRect.left,
        navPaddingLeft: parseFloat(cs.paddingLeft),
        navPaddingRight: parseFloat(cs.paddingRight),
        fits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      };
    });
    expect(pair.fits, `.chapters pair fits at ${width}px`).toBe(true);
    if (width > 560) {
      expect(pair.tracks, `${width}px has two tracks`).toHaveLength(2);
      expect(Math.abs(pair.tracks[0] - pair.tracks[1]), `${width}px equal tracks`).toBeLessThanOrEqual(1);
      expect(Math.abs(pair.prev.top - pair.next.top), `${width}px same row`).toBeLessThanOrEqual(1);
      expect(pair.prev.left, `${width}px prev in col 1`).toBeLessThan(pair.next.left);
      expect(
        pair.next.left - pair.prev.right,
        `${width}px column gap between cards`,
      ).toBeCloseTo(pair.gap, 0);
      expect(["left", "start"]).toContain(pair.prevAlign);
      expect(["right", "end"]).toContain(pair.nextAlign);
    } else {
      expect(pair.tracks, `${width}px has one track`).toHaveLength(1);
      expect(pair.next.top, `${width}px stacked below prev`).toBeGreaterThanOrEqual(pair.prev.bottom - 1);
      expect(pair.next.left).toBeCloseTo(pair.prev.left, 0);
      expect(["left", "start"]).toContain(pair.prevAlign);
      expect(["left", "start"]).toContain(pair.nextAlign);
      expect(pair.next.width).toBeCloseTo(pair.prev.width, 0);
    }
  }
});

test(".related keeps <a> as direct grid children with related-meta and a trailing arrow", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const width of [1440, 561, 560, 390, 320]) {
    await page.setViewportSize({ width, height: width > 560 ? 900 : 844 });
    await page.goto(agents);
    const section = page.locator("section.related");
    await expect(section).toHaveCount(1);
    await expect(section).toHaveAttribute("data-pagefind-ignore", "");

    const info = await section.evaluate((el) => {
      const cs = getComputedStyle(el);
      const tracks = cs.gridTemplateColumns.split(/\s+/).filter(Boolean).map((part) => parseFloat(part));
      const head = el.querySelector<HTMLElement>(".sectionHead")!;
      const cards = [...el.querySelectorAll<HTMLElement>(":scope > a")];
      const directOnly =
        [...el.children].every(
          (child) => child === head || child.tagName === "A",
        ) &&
        [...el.querySelectorAll("a")]
          .filter((a) => !a.closest(".sectionHead"))
          .every((a) => a.parentElement === el);
      const s = document.createElement("div");
      s.style.borderRadius = "var(--radius-card)";
      document.body.append(s);
      const cardRadius = getComputedStyle(s).borderRadius;
      s.remove();
      const headStyle = getComputedStyle(head);
      const gap = parseFloat(cs.columnGap);
      return {
        display: cs.display,
        tracks,
        gap,
        directOnly,
        headColStart: headStyle.gridColumnStart,
        headColEnd: headStyle.gridColumnEnd,
        headWidth: head.getBoundingClientRect().width,
        cards: cards.map((a) => {
          const strong = a.querySelector(":scope > strong");
          const meta = a.querySelector<HTMLElement>(":scope > .related-meta");
          return {
            strongLang: strong?.getAttribute("lang") ?? null,
            strongText: strong?.textContent?.trim() ?? "",
            metaText: meta?.textContent ?? "",
            metaCategoryLang: meta?.querySelector("span[lang='en']")?.getAttribute("lang") ?? null,
            metaLastTag: meta?.lastElementChild?.tagName ?? null,
            metaSvgCount: meta?.querySelectorAll("svg").length ?? 0,
            radius: getComputedStyle(a).borderRadius,
          };
        }),
        cardRadius,
      };
    });

    expect(info.display).toBe("grid");
    expect(info.directOnly, "every card is a direct child of section.related").toBe(true);
    expect(info.tracks).toHaveLength(width > 560 ? 2 : 1);
    expect(info.headColStart).toBe("1");
    expect(info.headColEnd).toBe("-1");
    const expectedSpan =
      info.tracks.reduce((sum, t) => sum + t, 0) +
      (info.tracks.length - 1) * info.gap;
    expect(info.headWidth).toBeCloseTo(expectedSpan, 0);
    expect(info.cards).toHaveLength(1);
    await expect(section.locator(":scope > a > .related-reason + strong")).toHaveText("Inside LLM Inference");
    await expect(section.locator(".related-reason")).toHaveText("Shared tag · LLMs");
    for (const card of info.cards) {
      expect(card.strongLang).toBe("en");
      expect(card.strongText.length).toBeGreaterThan(0);
      expect(card.metaText).toContain("min read");
      expect(card.metaCategoryLang).toBe("en");
      expect(card.metaLastTag).toBe("svg");
      expect(card.metaSvgCount).toBe(1);
      expect(card.radius).toBe(info.cardRadius);
    }
    await fits(page);
  }
});

test("chapter and related hover lift and arrow nudge run only under no-preference while prev keeps scaleX(-1)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page, { locale: "en", theme: "light" });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(gradient);
  await expect(page.locator(".chapters a")).toHaveCount(1);
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches),
    "desktop pointer supports hover media queries",
  ).toBe(true);

  // --- no-preference hover lift and arrow nudges on next ---
  const nextCard = page.locator('.chapters a[rel="next"]');
  const nextSvg = nextCard.locator(".chapter-kicker svg");
  await expect(nextCard).toHaveCSS("transform", "none");
  await nextCard.hover();
  await settle(page);
  await expect.poll(async () => Math.abs((await transformOf(nextCard)).f - -2)).toBeLessThan(0.1);
  await expect.poll(async () => Math.abs((await transformOf(nextSvg)).e - 3)).toBeLessThan(0.1);

  // Press scale on .chapters a (0.99) without triggering navigation on release.
  const cardBox = (await nextCard.boundingBox())!;
  const restCardWidth = cardBox.width;
  await page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2);
  await page.mouse.down();
  await expect
    .poll(async () => ((await nextCard.boundingBox())?.width ?? 0) / restCardWidth)
    .toBeLessThan(0.99 + 0.004);
  expect(((await nextCard.boundingBox())?.width ?? 0) / restCardWidth).toBeCloseTo(0.99, 2);
  await page.mouse.move(2, 2);
  await page.mouse.up();
  await settle(page);
  await expect.poll(async () => (await transformOf(nextCard)).raw).toBe("none");

  // Related card lift (translateY(-2px)) and trailing arrow nudge (translateX(3px)).
  await page.goto(agents);
  const relatedCard = page.locator(".related > a");
  const relatedArrow = relatedCard.locator(":scope > .related-meta svg");
  await expect(relatedArrow).toHaveCount(1);
  await relatedCard.scrollIntoViewIfNeeded();
  await settle(page);
  await relatedCard.hover();
  await settle(page);
  await expect.poll(async () => Math.abs((await transformOf(relatedCard)).f - -2)).toBeLessThan(0.1);
  await expect.poll(async () => Math.abs((await transformOf(relatedArrow)).e - 3)).toBeLessThan(0.1);
  await page.mouse.move(2, 2);
  await settle(page);

  // Prev page: static scaleX(-1) flip plus hover lift + leftward arrow nudge.
  await page.goto(training);
  const prevCard = page.locator('.chapters a[rel="prev"]');
  const prevSvg = prevCard.locator(".chapter-kicker svg");
  await expect(prevCard).toBeVisible();
  const restPrevSvg = await transformOf(prevSvg);
  expect(restPrevSvg.a).toBeCloseTo(-1, 3);
  expect(restPrevSvg.e).toBeCloseTo(0, 1);
  expect(restPrevSvg.f).toBeCloseTo(0, 1);

  await prevCard.hover();
  await settle(page);
  await expect.poll(async () => Math.abs((await transformOf(prevCard)).f - -2)).toBeLessThan(0.1);
  await expect.poll(async () => {
    const m = await transformOf(prevSvg);
    return Math.max(Math.abs(m.a - -1), Math.abs(m.e - -3));
  }).toBeLessThan(0.1);

  // --- reduced motion: lifts/nudges/presses off, prev static flip preserved ---
  await page.mouse.move(2, 2);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await settle(page);

  await prevCard.hover();
  await expect.poll(async () => (await transformOf(prevCard)).raw).toBe("none");
  await expect
    .poll(async () => {
      const m = await transformOf(prevSvg);
      return Math.max(Math.abs(m.a - -1), Math.abs(m.e), Math.abs(m.f));
    })
    .toBeLessThan(0.01);

  // Reduced motion leaves both the hit target and its content still.
  await page.goto(gradient);
  const printButton = page.locator("[data-print]");
  await expect(printButton).toBeVisible();
  await printButton.scrollIntoViewIfNeeded();
  const printBox = (await printButton.boundingBox())!;
  await page.mouse.move(printBox.x + printBox.width / 2, printBox.y + printBox.height / 2);
  await page.mouse.down();
  await expect(printButton.locator("span")).toHaveCSS("transform", "none");
  const reducedPressRatio = (await printButton.boundingBox())!.width / printBox.width;
  await page.mouse.move(2, 2);
  await page.mouse.up();
  expect(reducedPressRatio).toBeCloseTo(1, 2);

  const nextCardReduced = page.locator('.chapters a[rel="next"]');
  await nextCardReduced.scrollIntoViewIfNeeded();
  await nextCardReduced.hover();
  await expect.poll(async () => (await transformOf(nextCardReduced)).raw).toBe("none");
  await expect.poll(async () => (await transformOf(nextCardReduced.locator(".chapter-kicker svg"))).raw).toBe("none");

  await page.goto(agents);
  const relatedReduced = page.locator(".related > a");
  await relatedReduced.hover();
  await expect.poll(async () => (await transformOf(relatedReduced)).raw).toBe("none");
  await expect.poll(async () => (await transformOf(relatedReduced.locator(":scope > .related-meta svg"))).raw).toBe("none");

  // Only the toolbar content scales. Related cards still press as a unit.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.mouse.move(2, 2);
  await settle(page);
  await printButton.scrollIntoViewIfNeeded();
  const printRestBox = (await printButton.boundingBox())!;
  await page.mouse.move(printRestBox.x + printRestBox.width / 2, printRestBox.y + printRestBox.height / 2);
  await page.mouse.down();
  await expect(printButton.locator("span")).toHaveCSS(
    "transform", "matrix(0.975, 0, 0, 0.975, 0, 0)",
  );
  await expect(printButton).toHaveCSS("transform", "none");
  expect(await printButton.boundingBox()).toEqual(printRestBox);
  await page.mouse.move(2, 2);
  await page.mouse.up();

  await relatedReduced.scrollIntoViewIfNeeded();
  const relatedRestBox = (await relatedReduced.boundingBox())!;
  await page.mouse.move(relatedRestBox.x + relatedRestBox.width / 2, relatedRestBox.y + relatedRestBox.height / 2);
  await page.mouse.down();
  await expect
    .poll(async () => {
      const b = await relatedReduced.boundingBox();
      return Math.abs((b ? b.width / relatedRestBox.width : 1) - 0.99);
    })
    .toBeLessThan(0.005);
  await page.mouse.move(2, 2);
  await page.mouse.up();
  await page.emulateMedia({ reducedMotion: "no-preference" });
});

test("heading anchor keeps its 44px pseudo hit target and semantic hover/copied/manual colors", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page, { locale: "en", theme: "light" });
  await page.goto(agents);
  const anchor = page.locator(".prose .heading-anchor").first();
  await expect(anchor).toBeAttached();
  await anchor.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));

  const hitTarget = await anchor.evaluate((el) => {
    const before = getComputedStyle(el, "::before");
    const rect = el.getBoundingClientRect();
    const inset = parseFloat(before.top);
    return {
      position: before.position,
      width: rect.width - 2 * inset,
      height: rect.height - 2 * inset,
      hit:
        document.elementFromPoint(rect.right + 4, rect.top + rect.height / 2) === el,
    };
  });
  expect(hitTarget.position).toBe("absolute");
  expect(hitTarget.width).toBeGreaterThanOrEqual(44);
  expect(hitTarget.height).toBeGreaterThanOrEqual(44);
  expect(hitTarget.hit).toBe(true);

  // Hovering the anchor button itself gives the subtle surface.
  await anchor.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const box = (await anchor.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await settle(page);
  expect(
    await anchor.evaluate((el) => getComputedStyle(el).backgroundColor),
  ).toBe(await tokenColor(page, "surface-subtle"));

  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {};
  });
  await anchor.click({ force: true });
  await expect(anchor).toHaveAttribute("data-state", "copied");
  await expect(anchor).toHaveText("✓");
  await settle(page);
  expect(
    await anchor.evaluate((el) => ({
      color: getComputedStyle(el).color,
      bg: getComputedStyle(el).backgroundColor,
    })),
  ).toEqual({
    color: await tokenColor(page, "status-success"),
    bg: await tokenColor(page, "status-success-bg"),
  });

  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  await anchor.click({ force: true });
  await expect(anchor).toHaveAttribute("data-state", "manual");
  await expect(anchor).toHaveText("!");
  await settle(page);
  expect(
    await anchor.evaluate((el) => ({
      color: getComputedStyle(el).color,
      bg: getComputedStyle(el).backgroundColor,
    })),
  ).toEqual({
    color: await tokenColor(page, "status-warning"),
    bg: await tokenColor(page, "status-warning-bg"),
  });
});

// ---------------------------------------------------------------------------
// 5. Print rules, PDF budget and responsive axe sweeps
// ---------------------------------------------------------------------------

test("print restores pre top borders, normalizes blockquote/inline code/references and keeps training-dynamics to 2 pages", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const theme of ["light", "dark"] as const) {
    await prepare(page, { locale: "en", theme });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(agents);
    await expect(page.locator(".codebar")).toHaveCount(1);

    // Section 8 references print rules exercised on an in-memory bibliography
    // block (published articles intentionally carry none).
    await page.locator(".prose").evaluate((body) =>
      body.insertAdjacentHTML(
        "afterend",
        '<section class="references" id="print-references" data-pagefind-ignore><h2>References</h2><ol><li><a href="https://example.org/paper">Paper</a></li></ol></section>',
      ),
    );
    await page.emulateMedia({ media: "print" });
    await settle(page);

    const printed = await page.evaluate(() => {
      const probe = (prop: string, value: string) => {
        const s = document.createElement("span");
        s.style.setProperty(prop, value);
        document.body.append(s);
        const v = getComputedStyle(s).getPropertyValue(prop);
        s.remove();
        return v;
      };
      const pre = document.querySelector<HTMLElement>(".prose pre")!;
      const pcs = getComputedStyle(pre);
      const quote = document.querySelector<HTMLElement>(".prose blockquote")!;
      const qcs = getComputedStyle(quote);
      const code = document.querySelector<HTMLElement>(".prose :not(pre) > code")!;
      const ccs = getComputedStyle(code);
      const refs = document.querySelector<HTMLElement>("#print-references")!;
      const rcs = getComputedStyle(refs);
      const p = document.querySelector<HTMLElement>(".prose p")!;
      const pcss = getComputedStyle(p);
      const qFont = parseFloat(qcs.fontSize);
      return {
        barDisplay: getComputedStyle(document.querySelector(".codebar")!).display,
        preTopWidth: pcs.borderTopWidth,
        preTopStyle: pcs.borderTopStyle,
        preTopColor: pcs.borderTopColor,
        controlBorder: probe("border-top-color", "var(--border-control)"),
        preRadii: [
          pcs.borderTopLeftRadius,
          pcs.borderTopRightRadius,
          pcs.borderBottomLeftRadius,
          pcs.borderBottomRightRadius,
        ],
        controlRadius: probe("border-top-left-radius", "var(--radius-control)"),
        preBgImage: pcs.backgroundImage,
        pWrap: pcss.getPropertyValue("text-wrap"),
        pWrapStyle: pcss.getPropertyValue("text-wrap-style"),
        quoteMarginTop: parseFloat(qcs.marginTop),
        quoteMarginBottom: parseFloat(qcs.marginBottom),
        quoteFontSize: qFont,
        quotePaddingTop: parseFloat(qcs.paddingTop),
        quotePaddingLeft: parseFloat(qcs.paddingLeft),
        quoteBg: qcs.backgroundColor,
        quoteRadius: qcs.borderRadius,
        soft: probe("background-color", "var(--soft)"),
        codeBg: ccs.backgroundColor,
        codeBorderColor: ccs.borderTopColor,
        lineColor: probe("border-top-color", "var(--line)"),
        refsMarginTop: parseFloat(rcs.marginTop),
        refsMarginBottom: parseFloat(rcs.marginBottom),
        refsRootFont: parseFloat(getComputedStyle(document.documentElement).fontSize),
        refsPaddingTop: parseFloat(rcs.paddingTop),
        refsBorderColor: rcs.borderTopColor,
      };
    });
    expect(printed.barDisplay).toBe("none");
    expect(printed.preTopWidth).toBe("1px");
    expect(printed.preTopStyle).toBe("solid");
    expect(printed.preTopColor).toBe(printed.controlBorder);
    for (const radius of printed.preRadii) expect(radius).toBe(printed.controlRadius);
    expect(printed.preBgImage).toBe("none");
    expect(
      printed.pWrap === "wrap" || printed.pWrapStyle === "auto",
      `print .prose p text-wrap should be wrap, got ${JSON.stringify([printed.pWrap, printed.pWrapStyle])}`,
    ).toBe(true);
    expect(printed.quoteRadius).toBe("0px");
    expect(printed.quoteBg).toBe(printed.soft);
    expect(printed.quoteMarginTop).toBeCloseTo(0.75 * printed.quoteFontSize, 0);
    expect(printed.quoteMarginBottom).toBeCloseTo(0.75 * printed.quoteFontSize, 0);
    expect(printed.quotePaddingTop).toBeCloseTo(8, 0);
    expect(printed.quotePaddingLeft).toBeCloseTo(14.4, 0);
    expect(printed.codeBg).toBe(printed.soft);
    expect(printed.codeBorderColor).toBe(printed.lineColor);
    expect(printed.refsBorderColor).toBe(printed.lineColor);
    expect(printed.refsPaddingTop).toBeCloseTo(12.8, 0);
    await fits(page);
    await page.emulateMedia({ media: null });
  }

  // Section 8 2-page A4 PDF budget on training-dynamics (same hydration recipe
  // as reader-layout.spec.ts so figures render before generating the PDF).
  await prepare(page, { locale: "en", theme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(training);
  await page.locator(".mermaid-view").scrollIntoViewIfNeeded();
  await expect(page.locator(".mermaid-view svg").first()).toBeVisible();
  await page.locator(".chart").scrollIntoViewIfNeeded();
  await expect(page.locator(".chart")).toHaveAttribute("aria-busy", "false");
  await page.evaluate(() => document.fonts.ready);
  await page.emulateMedia({ media: "print" });
  await settle(page);
  const pdf = await page.pdf({ format: "A4" });
  const pages = pdf.toString("latin1").match(/\/Type\s*\/Page\b/g);
  expect(pages, "training-dynamics fits two A4 pages with text-wrap: wrap").toHaveLength(2);
  await page.emulateMedia({ media: null });
});

for (const width of widths) {
  test(`reader craft sweep holds at ${width}px in both locales and themes`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
    for (const locale of ["en", "zh-CN"] as const) {
      for (const theme of ["light", "dark"] as const) {
        await prepare(page, { locale, theme, fontScale: 1 });
        for (const path of [agents, gradient]) {
          await page.goto(path);
          await expect(page.locator("html")).toHaveAttribute("lang", locale);
          await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
          await expect(page.locator(".article-toolbar")).toBeVisible();
          await fits(page);
          expectToolbarRow(
            await measureRects(page.locator(".reader-buttons button")),
            `${width}px ${locale} ${theme} scale=1 ${path}`,
          );
          await expectNoAxeViolations(
            page,
            `${width}px ${locale} ${theme} fontScale=1 axe on ${path}`,
          );
        }
        for (const path of [training, inference]) {
          await page.goto(path);
          await fits(page);
        }
      }
    }
  });

  test(`reader craft sweep holds at ${width}px at fontScale 1.3`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
    for (const locale of ["en", "zh-CN"] as const) {
      for (const theme of ["light", "dark"] as const) {
        await prepare(page, { locale, theme, fontScale: 1.3 });
        for (const path of [agents, gradient]) {
          await page.goto(path);
          await expect(page.locator("html")).toHaveAttribute("lang", locale);
          await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
          await expect(page.locator(".article-toolbar")).toBeVisible();
          expect(
            await page.evaluate(() =>
              getComputedStyle(document.documentElement)
                .getPropertyValue("--font-scale")
                .trim(),
            ),
            `${width}px fontScale preference applied`,
          ).toBe("1.3");
          await fits(page);
          expectToolbarRow(
            await measureRects(page.locator(".reader-buttons button")),
            `${width}px ${locale} ${theme} scale=1.3 ${path}`,
          );
          await expectNoAxeViolations(
            page,
            `${width}px ${locale} ${theme} fontScale=1.3 axe on ${path}`,
          );
        }
        for (const path of [training, inference]) {
          await page.goto(path);
          await fits(page);
        }
      }
    }
  });
}

test(".related cards clamp titles to two lines and lift border and title to accent on hover", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const width of [390, 1440]) {
    for (const theme of ["light", "dark"] as const) {
      await page.setViewportSize({ width, height: width > 560 ? 900 : 844 });
      await prepare(page, { locale: "en", theme, fontScale: 1 });
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(agents);
      const cards = page.locator("section.related > a");
      await expect(cards).toHaveCount(1);
      await expect(cards.locator(".related-reason")).toHaveText("Shared tag · LLMs");
      await page.evaluate(() => document.fonts.ready);

      for (const card of await cards.all()) {
        await expect(card).toHaveAttribute("data-navigable-card", "");
        await expect(card).toHaveAttribute("data-card-primary", "");
        await expect(card).toHaveAttribute("draggable", "false");
      }

      const strong = cards.first().locator(":scope > strong");
      const titleStyle = await strong.evaluate((el) => {
        const cs = getComputedStyle(el);
        const cardCs = getComputedStyle(el.parentElement!);
        return {
          display: cs.display,
          lineClamp: cs.getPropertyValue("-webkit-line-clamp"),
          boxOrient: cs.getPropertyValue("-webkit-box-orient"),
          overflow: cs.overflow,
          userSelect: cs.userSelect,
          userDrag: cardCs.getPropertyValue("-webkit-user-drag"),
        };
      });
      // Chromium's modern line-clamp computes legacy -webkit-box to flow-root.
      expect(["-webkit-box", "flow-root"]).toContain(titleStyle.display);
      expect(titleStyle.lineClamp).toBe("2");
      expect(titleStyle.boxOrient).toBe("vertical");
      expect(titleStyle.overflow).toBe("hidden");
      expect(titleStyle.userSelect).toBe("text");
      expect(titleStyle.userDrag).toBe("none");
      await expect(strong).toHaveCSS("color", await tokenColor(page, "ink"));

      await cards.first().evaluate((el) =>
        el.scrollIntoView({ block: "center", behavior: "instant" }),
      );
      await page.mouse.move(2, 2);
      await settle(page);
      await cards.first().hover();
      await settle(page);
      const expectedBorder = await tokenColor(page, "card-hover-border");
      const expectedAccent = await tokenColor(page, "accent");
      await expect
        .poll(() =>
          cards.first().evaluate((el) => getComputedStyle(el).borderTopColor),
        )
        .toBe(expectedBorder);
      await expect
        .poll(() =>
          strong.evaluate((el) => getComputedStyle(el).color),
        )
        .toBe(expectedAccent);
      const hoverBg = await cards
        .first()
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(hoverBg).toBe(await tokenColor(page, "surface-elevated"));

      // A long title stays within two lines and causes zero horizontal overflow.
      const longTitle =
        "An exceptionally long related reading title designed to verify that two-line truncation keeps the card compact and balanced without horizontal overflow";
      const clampGeometry = await strong.evaluate((el, text) => {
        const original = el.textContent;
        el.textContent = text;
        const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
        const height = el.getBoundingClientRect().height;
        el.textContent = original;
        return { height, lineHeight };
      }, longTitle);
      expect(clampGeometry.lineHeight).toBeGreaterThan(0);
      expect(clampGeometry.height).toBeLessThanOrEqual(
        clampGeometry.lineHeight * 2.2,
      );

      await page.mouse.move(2, 2);
      await settle(page);
      await fits(page);
    }
  }
});

type RelatedNavState = { loads: number; swaps: number; token: string };

async function relatedNavState(page: Page): Promise<RelatedNavState> {
  return page.evaluate(
    () =>
      (window as unknown as { __relatedNav: RelatedNavState }).__relatedNav,
  );
}

async function gotoRelatedReady(page: Page, path: string) {
  await page.goto(path);
  await page.waitForFunction(
    () =>
      ((window as unknown as { __relatedNav?: RelatedNavState }).__relatedNav
        ?.loads ?? 0) >= 1,
  );
}

test(".related same-element primary cards handle click, title drag selection, modifier click and Enter", async ({
  page,
  context,
  browserName,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const state = {
      loads: 0,
      swaps: 0,
      token: Math.random().toString(36).slice(2),
    };
    (window as unknown as { __relatedNav: typeof state }).__relatedNav = state;
    document.addEventListener("astro:page-load", () => {
      state.loads += 1;
    });
    document.addEventListener("astro:before-swap", () => {
      state.swaps += 1;
    });
  });

  async function expectSingleRelatedSwap(
    action: () => Promise<void>,
    expectedPath: string,
  ) {
    const before = await relatedNavState(page);
    const origin = new URL(page.url()).origin;
    await action();
    await expect(page).toHaveURL(new URL(expectedPath, origin).href);
    await expect
      .poll(async () => (await relatedNavState(page)).loads - before.loads, {
        timeout: 6000,
      })
      .toBe(1);
    await page.waitForTimeout(250);
    const after = await relatedNavState(page);
    expect(after.loads - before.loads).toBe(1);
    expect(after.swaps - before.swaps).toBe(1);
    expect(after.token).toBe(before.token);
  }

  async function expectNoRelatedNavigation(action: () => Promise<void>) {
    const beforeUrl = page.url();
    const before = await relatedNavState(page);
    await action();
    await page.waitForTimeout(250);
    const after = await relatedNavState(page);
    expect(page.url()).toBe(beforeUrl);
    expect(after.loads - before.loads).toBe(0);
    expect(after.swaps - before.swaps).toBe(0);
    expect(after.token).toBe(before.token);
  }

  // 1. Direct click on the title navigates exactly once via ClientRouter.
  await gotoRelatedReady(page, agents);
  const firstCard = page.locator("section.related > a").first();
  const firstHref = (await firstCard.getAttribute("href"))!;
  await expectSingleRelatedSwap(
    () => firstCard.locator("strong").click(),
    firstHref,
  );

  // 2. Real mouse drags across the title select text and never navigate.
  await gotoRelatedReady(page, agents);
  const title = page.locator("section.related > a strong").first();
  await title.evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  await page.evaluate(() => document.fonts.ready);
  const { edge, inside, end, y } = await title.evaluate((strong) => {
    const text = strong.firstChild!;
    const range = document.createRange();
    const character = (index: number) => {
      range.setStart(text, index);
      range.setEnd(text, index + 1);
      return range.getBoundingClientRect();
    };
    const first = character(0);
    const start = character(2);
    const last = character(10);
    (window as unknown as { __relatedClicks: Array<{ prevented: boolean; related: boolean }> }).__relatedClicks =
      [];
    document.addEventListener(
      "click",
      (event) => {
        (window as unknown as { __relatedClicks: Array<{ prevented: boolean; related: boolean }> }).__relatedClicks.push({
          prevented: event.defaultPrevented,
          related:
            event.target instanceof Element &&
            !!event.target.closest("section.related > a"),
        });
      },
      true,
    );
    return {
      // Start on the leading edge of the first glyph: starting on anchor
      // padding outside the text run initiates a native link drag in Chromium.
      edge: first.left + 1,
      inside: Math.round(start.left + start.width / 3),
      end: last.left + last.width / 2,
      y: start.top + start.height / 2,
    };
  });

  const dragAndExpectSelection = async (from: number) => {
    await expectNoRelatedNavigation(async () => {
      await page.mouse.move(from, y);
      await page.mouse.down();
      await page.mouse.move(end, y, { steps: 8 });
      await page.mouse.up();
    });
    const clicks = await page.evaluate(
      () =>
        (window as unknown as { __relatedClicks: Array<{ prevented: boolean; related: boolean }> }).__relatedClicks.splice(0),
    );
    expect(clicks.filter((c) => c.related && !c.prevented)).toEqual([]);
    const selected = await title.evaluate((strong) => {
      const selection = window.getSelection();
      return selection?.containsNode(strong, true)
        ? selection.toString().trim()
        : "";
    });
    expect(selected.length).toBeGreaterThan(0);
    expect((await title.innerText()).replace(/\s+/g, " ")).toContain(
      selected.replace(/\s+/g, " "),
    );
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
  };

  await dragAndExpectSelection(edge);
  if (browserName === "chromium") {
    await dragAndExpectSelection(inside);
  }

  // 3. Modifier click keeps native new-tab behavior without swapping this tab.
  await gotoRelatedReady(page, agents);
  const modifierCard = page.locator("section.related > a").first();
  await modifierCard.evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  await settle(page);
  const modifierHref = (await modifierCard.getAttribute("href"))!;
  const origin = new URL(page.url()).origin;
  const beforeModifier = await relatedNavState(page);
  const tabs: Page[] = [];
  const onPage = (tab: Page) => tabs.push(tab);
  context.on("page", onPage);
  try {
    const newTabModifier = process.platform === "darwin" ? "Meta" : "Control";
    await modifierCard.click({ modifiers: [newTabModifier] });
    await expect.poll(() => tabs.length).toBe(1);
    await expect(tabs[0]).toHaveURL(new URL(modifierHref, origin).href);
    await page.waitForTimeout(250);
    expect(new URL(page.url()).pathname).toBe(agents);
    const afterModifier = await relatedNavState(page);
    expect(afterModifier.loads - beforeModifier.loads).toBe(0);
    expect(afterModifier.swaps - beforeModifier.swaps).toBe(0);
    expect(afterModifier.token).toBe(beforeModifier.token);
  } finally {
    context.off("page", onPage);
    for (const tab of tabs) await tab.close();
  }

  // 4. Keyboard focus + Enter navigates cleanly once.
  await gotoRelatedReady(page, agents);
  const keyboardCard = page.locator("section.related > a").first();
  const keyboardHref = (await keyboardCard.getAttribute("href"))!;
  await keyboardCard.focus();
  await expect(keyboardCard).toBeFocused();
  await expectSingleRelatedSwap(
    () => page.keyboard.press("Enter"),
    keyboardHref,
  );
});
