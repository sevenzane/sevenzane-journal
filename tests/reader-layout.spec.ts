import { test, expect, type Page } from "@playwright/test";

// Slice S4 — reader geometry (F14), softer diagrams (F15), the opt-in wide
// tier (F20) and the completed optimizer step diagram (§01). Every geometry
// expectation is derived from measured layout, never from magic numbers.

const gradient = "/articles/gradient-descent/";
const training = "/articles/training-dynamics/";
const moduleLabels = ["Mini-batch", "Model", "Loss", "Backward", "Update"];

// Every test drives its own viewport sizes, including the 390px passes, so the
// mobile project would only duplicate the desktop run.
test.skip(
  ({ viewport }) => (viewport?.width ?? 0) < 931,
  "the desktop project also drives the 390px passes",
);
const sweepWidths = [931, 1280, 1440, 1728] as const;

type Box = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
};

type Layout = {
  column: Box;
  article: Box;
  proseWidth: number;
  toc: Box | null;
  sidebar: Box | null;
  splitter: Box | null;
  wide: Box[];
  handles: Box[];
  handleHits: boolean[];
  mermaidContained: boolean;
  fits: boolean;
};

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

const overlaps = (a: Box, b: Box, pad = 0.5) =>
  a.left < b.right - pad &&
  a.right > b.left + pad &&
  a.top < b.bottom - pad &&
  a.bottom > b.top + pad;

// One serialized measurement of everything the wide tier must respect.
async function layout(page: Page): Promise<Layout> {
  return page.evaluate(() => {
    const box = (el: Element): Box => {
      const b = el.getBoundingClientRect();
      return {
        left: b.left,
        right: b.right,
        top: b.top,
        bottom: b.bottom,
        width: b.width,
      };
    };
    const shown = (el: Element | null) =>
      !!el &&
      getComputedStyle(el).display !== "none" &&
      getComputedStyle(el).visibility !== "hidden";
    const column = document.querySelector(".page-column")!;
    const article = document.querySelector(".reader article")!;
    const toc = document.querySelector("aside.toc");
    const sidebar = document.getElementById("knowledge-sidebar");
    const splitter = document.getElementById("sidebar-resize");
    const mastH =
      parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          "--mast-h",
        ),
      ) || 76;
    const blocks = [...document.querySelectorAll(".prose .wide-content")].filter(shown);
    const handles = [...document.querySelectorAll<HTMLElement>(".reader-edge")]
      .filter((h) => !h.hidden && shown(h));
    const originalY = scrollY;
    const handleHits = blocks.flatMap((block) => {
      block.scrollIntoView({ block: "center", behavior: "instant" });
      const rect = block.getBoundingClientRect();
      const y = (Math.max(mastH, rect.top) + Math.min(innerHeight, rect.bottom)) / 2;
      return handles.map((handle) => {
        const b = handle.getBoundingClientRect();
        return y >= rect.top && y < rect.bottom &&
          document.elementFromPoint(b.left + b.width / 2, y) === handle;
      });
    });
    window.scrollTo({ top: originalY, behavior: "instant" });
    const mermaid = document.querySelector(".mermaid-view");
    return {
      column: box(column),
      article: box(article),
      proseWidth: document.querySelector(".prose")!.clientWidth,
      toc: shown(toc) ? box(toc!) : null,
      sidebar: shown(sidebar) ? box(sidebar!) : null,
      splitter: shown(splitter) ? box(splitter!) : null,
      wide: blocks.map(box),
      handles: handles.map(box),
      handleHits,
      mermaidContained: mermaid
        ? mermaid.scrollWidth <= mermaid.clientWidth
        : true,
      fits:
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    };
  });
}

async function hydrateMermaid(page: Page) {
  await page.locator(".mermaid-view").scrollIntoViewIfNeeded();
  await expect(page.locator(".mermaid-view svg").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

test("optimizer diagram shows all five steps in both layouts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(training);
  await page.evaluate(() => document.fonts.ready);

  const horizontal = page.locator("svg.architecture:not(.vertical)");
  const vertical = page.locator("svg.architecture.vertical");
  await expect(horizontal).toBeVisible();
  await expect(vertical).toBeHidden();
  for (const svg of [horizontal, vertical]) {
    const label = await svg.getAttribute("aria-label");
    expect(label, "accessible pipeline label").toBe(moduleLabels.join(" to "));
    expect(label!.endsWith("Backward to Update")).toBe(true);
  }

  const checkSteps = () =>
    page.evaluate(() => {
      const svg = [...document.querySelectorAll("svg.architecture")].find(
        (el) => getComputedStyle(el).display !== "none",
      )!;
      const svgBox = svg.getBoundingClientRect();
      const texts = [...svg.querySelectorAll("text")];
      const clipped = texts.filter((t) => {
        const b = t.getBoundingClientRect();
        return (
          b.left < svgBox.left - 1 ||
          b.right > svgBox.right + 1 ||
          b.top < svgBox.top - 1 ||
          b.bottom > svgBox.bottom + 1
        );
      });
      return {
        labels: texts.map((t) => t.textContent),
        clipped: clipped.length,
        connectors: svg.querySelectorAll("path").length,
      };
    });

  expect(await checkSteps()).toEqual({
    labels: moduleLabels,
    clipped: 0,
    connectors: moduleLabels.length - 1,
  });

  // The compact layout swaps in the vertical copy without clipping a step.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  await expect(vertical).toBeVisible();
  await expect(horizontal).toBeHidden();
  expect(await checkSteps()).toEqual({
    labels: moduleLabels,
    clipped: 0,
    connectors: moduleLabels.length - 1,
  });
  await fits(page);
});

test("reader gutter adapts to the page container", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(gradient);
  await page.evaluate(() => document.fonts.ready);
  if ((await page.locator("html").getAttribute("data-sidebar")) !== "open") {
    await page.locator("#sidebar-toggle").click();
    await page.waitForTimeout(300);
  }

  const gutter = () =>
    page.evaluate(() => {
      const reader = document.querySelector(".reader")!;
      const aside = document.querySelector("aside.toc")!;
      const article = document.querySelector(".reader article")!;
      return {
        column: document.querySelector(".page-column")!.clientWidth,
        gap: parseFloat(getComputedStyle(reader).columnGap),
        tocOffset: aside.getBoundingClientRect().left - article.getBoundingClientRect().right,
      };
    });

  // The gutter tracks the page container: the compact band (930 < column
  // <= 1092) reserves 1.75rem, everything wider follows the 3% tier.
  const expectedGap = (column: number) =>
    column > 930 && column <= 1092
      ? 28
      : Math.max(24, Math.min(56, column * 0.03));
  for (const [width, expected] of [
    [1280, 1012],
    [1440, 1172],
    [1728, 1460],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);
    const g = await gutter();
    expect(g.column, `page column at ${width}`).toBe(expected);
    expect(g.gap).toBeCloseTo(expectedGap(g.column), 1);
    expect(g.tocOffset).toBeCloseTo(g.gap, 1);
  }

  // The compact band ends at the 1092/1093 boundary.
  await page.setViewportSize({ width: 931, height: 900 });
  await page.waitForTimeout(150);
  expect(await gutter()).toMatchObject({ gap: 28, tocOffset: 28 });
  await page.setViewportSize({ width: 1092, height: 900 });
  await page.waitForTimeout(150);
  expect((await gutter()).gap).toBe(28);
  await page.setViewportSize({ width: 1093, height: 900 });
  await page.waitForTimeout(150);
  const wide = await gutter();
  expect(wide.gap).toBeCloseTo(Math.max(24, Math.min(56, wide.column * 0.03)), 1);
  await fits(page);
});

test("compact reader leaves clearance for the right handle and guards the splitter", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(gradient);
  const left = page.locator('[data-reader-edge="left"]');
  const right = page.locator('[data-reader-edge="right"]');
  // At a 1012px column the article starts exactly 28px beyond the splitter.
  for (const width of [960, 961, 1011, 1012, 1092]) {
    // Keep the dock visible even at the lower end of the container range.
    const viewport = Math.max(1280, width + 268);
    await page.setViewportSize({ width: viewport, height: 900 });
    await page.evaluate((dock) => {
      document.documentElement.style.setProperty("--sidebar-width", dock + "px");
    }, viewport - width);
    await expect(page.locator(".page-column")).toHaveCSS("width", width + "px");
    if (width >= 1012) await expect(left).toBeVisible();
    else await expect(left).toBeHidden();
    if (width === 960) {
      await expect(right).toBeHidden();
      continue;
    }
    await expect(right).toBeVisible();
    const g = await layout(page);
    expect(g.toc!.left - g.handles.at(-1)!.right).toBe(4);
    for (const handle of g.handles) {
      expect(handle.width).toBe(24);
      expect(overlaps(handle, g.article, 0)).toBe(false);
      expect(handle.left - g.splitter!.right).toBeGreaterThanOrEqual(4);
    }
  }
});

test("ordinary tables fill the column and wide blocks stay contained", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(gradient);
  await page.evaluate(() => document.fonts.ready);

  for (const width of [390, 931, 1280, 1440, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);
    const m = await page.evaluate(() => {
      const prose = document.querySelector(".prose")!;
      const article = document.querySelector(".reader article")!;
      const ab = article.getBoundingClientRect();
      return {
        column: prose.clientWidth,
        tables: [
          ...document.querySelectorAll<HTMLElement>(".prose .table-wrap"),
        ].map((w) => ({
          wrap: w.clientWidth,
          table: w.querySelector("table")!.offsetWidth,
        })),
        wide: [
          ...document.querySelectorAll(
            ".prose > .wide-content, .prose > astro-island > .wide-content",
          ),
        ].map((el) => el.getBoundingClientRect()),
        articleLeft: ab.left,
        articleRight: ab.right,
      };
    });
    expect(m.tables.length).toBeGreaterThan(0);
    for (const t of m.tables) {
      expect(t.wrap, `${width}px: table wrapper fills the column`).toBe(
        m.column,
      );
      expect(
        t.table,
        `${width}px: table never shrinks below the column`,
      ).toBeGreaterThanOrEqual(t.wrap);
    }
    for (const w of m.wide) {
      expect(Math.round(w.width), `${width}px: wide block column width`).toBe(
        m.column,
      );
      expect(w.left).toBeGreaterThanOrEqual(m.articleLeft - 0.5);
      expect(w.right).toBeLessThanOrEqual(m.articleRight + 0.5);
    }
    await fits(page);
  }
});

test("wide content never collides with the toc, sidebar, splitter or handles", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(training);

  const check = async (label: string) => {
    const g = await layout(page);
    expect(g.wide.length, `${label}: opted-in blocks present`).toBeGreaterThanOrEqual(2);
    for (const w of g.wide) {
      for (const handle of g.handles)
        expect(overlaps(w, handle, 0), `${label}: handle clear of figure`).toBe(false);
      if (g.toc)
        expect(overlaps(w, g.toc), `${label}: clear of aside.toc`).toBe(false);
      if (g.sidebar)
        expect(overlaps(w, g.sidebar), `${label}: clear of the sidebar`).toBe(
          false,
        );
      if (g.splitter)
        expect(
          overlaps(w, g.splitter),
          `${label}: clear of the splitter`,
        ).toBe(false);
      expect(w.left, `${label}: inside the page column`).toBeGreaterThanOrEqual(
        g.column.left - 0.5,
      );
      expect(w.right, `${label}: inside the page column`).toBeLessThanOrEqual(
        g.column.right + 0.5,
      );
    }
    for (const hit of g.handleHits)
      expect(hit, `${label}: reader handle stays interactive`).toBe(true);
    expect(g.mermaidContained, `${label}: mermaid scrolls locally`).toBe(true);
    expect(g.fits, `${label}: no horizontal overflow`).toBe(true);
    return g;
  };

  // Each dock exercises 32 viewport, focus and reading preset combinations.
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const dock of [268, 220, 420, "collapsed"] as const) {
    await page.evaluate((dock) => {
      localStorage.setItem("sidebar-collapsed", String(dock === "collapsed"));
      localStorage.setItem("sidebar-width", String(dock === "collapsed" ? 268 : dock));
      localStorage.removeItem("sz:focus:v1");
    }, dock);
    await page.reload();
    await hydrateMermaid(page);
    for (const focus of [false, true]) {
      if (focus) {
        await page.keyboard.press("Alt+Shift+F");
        await expect(page.locator("html")).toHaveAttribute("data-focus", "true");
      }
      for (const width of sweepWidths) {
        await page.setViewportSize({ width, height: 900 });
        for (const mode of ["narrow", "medium", "wide", "full"]) {
          await page.evaluate((mode) => {
            document.querySelector<HTMLButtonElement>(`[data-mode-width="${mode}"]`)!.click();
          }, mode);
          await expect(page.locator("html")).toHaveAttribute("data-width", mode);
          await page.evaluate(
            () =>
              new Promise<void>((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
              ),
          );
          const label = `${width}px dock=${dock} focus=${focus} ${mode}`;
          const g = await check(label);
          const docked = width >= 1280 && !focus && dock !== "collapsed";
          expect(g.column.width, label).toBe(width - (docked ? dock : 0));
          if (width > 1092 && g.column.width > 960)
            expect(g.handles.length, label).toBeGreaterThanOrEqual(focus ? 2 : 1);
          if (focus) {
            expect(g.toc, label).toBeNull();
            for (const handle of g.handles) {
              expect(handle.left, label).toBeGreaterThanOrEqual(12);
              expect(handle.right, label).toBeLessThanOrEqual(width - 12);
            }
          }
          for (const w of g.wide) {
            if (focus && g.column.width - g.article.width > 58) {
              expect(w.width, label).toBeGreaterThan(g.article.width + 1);
              expect(g.article.left - w.left, label).toBeCloseTo(w.right - g.article.right, 1);
            } else {
              expect(Math.round(w.width), label).toBe(g.proseWidth);
            }
          }
        }
      }
    }
  }
});

test("toc rows carry the active marker and a neutral hover in both themes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const theme of ["light", "dark"] as const) {
    await page.goto(gradient);
    await page.evaluate((t) => localStorage.setItem("theme", t), theme);
    await page.reload();
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
      const headings = document.querySelectorAll(".prose h2[id]");
      headings[1].scrollIntoView({ block: "start", behavior: "instant" });
    });
    await page.waitForTimeout(200);
    await expect(
      page.locator('aside.toc a[aria-current="location"]'),
    ).toHaveCount(1);

    const active = await page.evaluate(() => {
      const probe = (prop: string, value: string) => {
        const el = document.createElement("span");
        el.style.setProperty(prop, value);
        document.body.append(el);
        const v = (getComputedStyle(el) as unknown as Record<string, string>)[
          prop
        ];
        el.remove();
        return v;
      };
      const a = document.querySelector<HTMLElement>(
        'aside.toc a[aria-current="location"]',
      )!;
      const cs = getComputedStyle(a);
      return {
        color: cs.color,
        accent: probe("color", "var(--accent)"),
        weight: cs.fontWeight,
        shadow: cs.boxShadow,
        accentBar: probe("box-shadow", "inset 2px 0 0 var(--accent)"),
        bg: cs.backgroundColor,
      };
    });
    expect(active.color, `${theme}: active row uses accent text`).toBe(
      active.accent,
    );
    expect(active.weight, `${theme}: active row is emphasized`).toBe("600");
    expect(active.shadow, `${theme}: inset accent marker`).toBe(active.accentBar);
    const alpha = Number(active.bg.match(/[\d.]+/g)?.[3]);
    expect(alpha, `${theme}: active tint`).toBeGreaterThan(0);
    expect(alpha, `${theme}: no heavy background`).toBeLessThanOrEqual(0.12);

    // Hovering an inactive row stays neutral: ink text, control-grade edge.
    const link = page.locator("aside.toc a:not(.active)").first();
    await link.scrollIntoViewIfNeeded();
    const box = (await link.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    // Let a frame process the synthetic mouse move before reading :hover.
    await page.waitForTimeout(100);
    const hover = await page.evaluate(() => {
      const probe = (prop: string, value: string) => {
        const el = document.createElement("span");
        el.style.setProperty(prop, value);
        document.body.append(el);
        const v = (getComputedStyle(el) as unknown as Record<string, string>)[
          prop
        ];
        el.remove();
        return v;
      };
      const hovered = [...document.querySelectorAll("aside.toc a")].find((a) =>
        a.matches(":hover"),
      ) as HTMLElement;
      const cs = getComputedStyle(hovered);
      return {
        hovered: !!hovered,
        color: cs.color,
        ink: probe("color", "var(--ink)"),
        accent: probe("color", "var(--accent)"),
        border: cs.borderLeftColor,
        borderControl: probe("border-color", "var(--border-control)"),
        bg: cs.backgroundColor,
        paper: probe("background-color", "var(--paper)"),
      };
    });
    expect(hover.hovered, `${theme}: hover state reached`).toBe(true);
    expect(hover.color, `${theme}: neutral ink hover`).toBe(hover.ink);
    expect(hover.border, `${theme}: control-grade hover edge`).toBe(
      hover.borderControl,
    );
    expect(hover.bg, `${theme}: hover keeps a quiet surface`).toBe(
      "rgba(0, 0, 0, 0)",
    );
    expect(hover.color, `${theme}: hover is not an accent wash`).not.toBe(
      hover.accent,
    );
  }

  // The compact contents disclosure follows the same rules.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(gradient);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    document.querySelector<HTMLDetailsElement>("details.toc")!.open = true;
    const headings = document.querySelectorAll(".prose h2[id]");
    headings[1].scrollIntoView({ block: "start", behavior: "instant" });
  });
  await page.waitForTimeout(200);
  const targets = page.locator("details.toc summary, details.toc a");
  expect(await targets.count()).toBeGreaterThan(1);
  for (const target of await targets.all())
    expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const mobile = await page.evaluate(() => {
    const probe = (prop: string, value: string) => {
      const el = document.createElement("span");
      el.style.setProperty(prop, value);
      document.body.append(el);
      const v = (getComputedStyle(el) as unknown as Record<string, string>)[
        prop
      ];
      el.remove();
      return v;
    };
    const a = document.querySelector<HTMLElement>(
      'details.toc a[aria-current="location"]',
    )!;
    const cs = getComputedStyle(a);
    return {
      aside: getComputedStyle(document.querySelector("aside.toc")!).display,
      details: getComputedStyle(document.querySelector("details.toc")!).display,
      color: cs.color,
      accent: probe("color", "var(--accent)"),
      weight: cs.fontWeight,
      shadow: cs.boxShadow,
      accentBar: probe("box-shadow", "inset 2px 0 0 var(--accent)"),
    };
  });
  expect(mobile.aside).toBe("none");
  expect(mobile.details).toBe("block");
  expect(mobile.color).toBe(mobile.accent);
  expect(mobile.weight).toBe("600");
  expect(mobile.shadow).toBe(mobile.accentBar);
});

test("diagram nodes use neutral surfaces and borders in both themes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const theme of ["light", "dark"] as const) {
    await page.goto(training);
    await page.evaluate((t) => localStorage.setItem("theme", t), theme);
    await page.reload();
    await hydrateMermaid(page);

    const colors = await page.evaluate(() => {
      const probe = (prop: string, value: string) => {
        const el = document.createElement("span");
        el.style.setProperty(prop, value);
        document.body.append(el);
        const v = (getComputedStyle(el) as unknown as Record<string, string>)[
          prop
        ];
        el.remove();
        return v;
      };
      const archRect = document.querySelector("svg.architecture rect")!;
      const archConnector = document.querySelector("svg.architecture path")!;
      const mermaidNode = document.querySelector(
        ".mermaid-view svg g.node rect, .mermaid-view svg .node .label-container",
      )!;
      const mermaidEdge = document.querySelector(
        ".mermaid-view svg .flowchart-link",
      )!;
      return {
        archFill: getComputedStyle(archRect).fill,
        archStroke: getComputedStyle(archRect).stroke,
        archConnector: getComputedStyle(archConnector).stroke,
        mermaidFill: getComputedStyle(mermaidNode).fill,
        mermaidStroke: getComputedStyle(mermaidNode).stroke,
        mermaidEdge: getComputedStyle(mermaidEdge).stroke,
        surfaceSubtle: probe("background-color", "var(--surface-subtle)"),
        borderControl: probe("border-color", "var(--border-control)"),
        muted: probe("color", "var(--muted)"),
        ink: probe("color", "var(--ink)"),
        soft: probe("background-color", "var(--soft)"),
        accent: probe("color", "var(--accent)"),
      };
    });

    expect(colors.archFill, `${theme}: architecture node surface`).toBe(
      colors.surfaceSubtle,
    );
    expect(colors.archStroke, `${theme}: architecture node boundary`).toBe(
      colors.borderControl,
    );
    expect(colors.archConnector, `${theme}: restrained connector`).toBe(
      colors.muted,
    );
    expect(colors.archFill, `${theme}: not the decorative wash`).not.toBe(
      colors.soft,
    );
    expect(colors.archStroke, `${theme}: not the accent border`).not.toBe(
      colors.accent,
    );
    expect(colors.mermaidFill, `${theme}: mermaid node surface`).toBe(
      colors.surfaceSubtle,
    );
    expect(colors.mermaidStroke, `${theme}: mermaid node boundary`).toBe(
      colors.borderControl,
    );
    expect(colors.mermaidFill, `${theme}: mermaid not the wash`).not.toBe(
      colors.soft,
    );
    // lineColor stays semantic: muted edges in light, ink edges in dark.
    expect(colors.mermaidEdge, `${theme}: mermaid edge stays semantic`).toBe(
      theme === "dark" ? colors.ink : colors.muted,
    );
  }
});

test("constrained inward ArrowLeft from Full shrinks on the first step", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(gradient);
  await page.evaluate(() => {
    localStorage.setItem(
      "sz:user-prefs:v1",
      JSON.stringify({ version: 1, fontScale: 1, leading: 1.8, layouts: { reader: { width: "full", measure: 1080 } } }),
    );
  });
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator("html")).toHaveAttribute("data-width", "full");

  // Derive the ceiling from measured geometry, exactly like reader-resize.
  const before = await page.evaluate(() => {
    const column = document.querySelector(".page-column")!;
    const aside = document.querySelector("aside.toc")!;
    const gap = parseFloat(
      getComputedStyle(document.querySelector(".reader")!).columnGap,
    );
    const tocReserve = Math.ceil(aside.getBoundingClientRect().width) + gap;
    const article = document.querySelector(".reader article")!;
    return {
      available: Math.floor(column.clientWidth - 24 - tocReserve),
      rendered: Math.round(article.getBoundingClientRect().width),
    };
  });
  expect(before.available, "Full is constrained at 1280 with the dock open").toBeLessThan(1080);
  expect(before.rendered).toBeCloseTo(before.available, 0);

  const handle = page.locator('[data-reader-edge="right"]');
  await expect(handle).toBeVisible();
  await handle.focus();
  await expect(handle).toHaveAttribute("aria-valuenow", String(before.rendered));
  await page.keyboard.press("ArrowLeft");

  const after = await page.evaluate(() => ({
    stored: JSON.parse(localStorage.getItem("sz:user-prefs:v1")!).layouts.reader.measure,
    valueNow: document
      .querySelector('[data-reader-edge="right"]')!
      .getAttribute("aria-valuenow"),
    rendered: Math.round(
      document
        .querySelector(".reader article")!
        .getBoundingClientRect().width,
    ),
  }));
  expect(after.stored).toBeLessThan(1080);
  expect(after.stored).toBeLessThanOrEqual(before.available);
  expect((after.stored - 560) % 20, "measure stays on the preference grid").toBe(0);
  expect(after.valueNow).toBe(String(after.stored));
  expect(after.rendered, "first inward step visibly shrinks the article").toBeLessThan(
    before.rendered,
  );
  await fits(page);
});

test("print media restores the ordinary single column", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(training);
  await hydrateMermaid(page);
  await page.locator(".chart").scrollIntoViewIfNeeded();
  await expect(page.locator(".chart")).toHaveAttribute("aria-busy", "false");
  await page.keyboard.press("Alt+Shift+F");
  await expect(page.locator("html")).toHaveAttribute("data-focus", "true");
  await page.waitForTimeout(300);

  const screen = await layout(page);
  for (const w of screen.wide)
    expect(w.width, "the wide tier is active before printing").toBeGreaterThan(
      screen.article.width + 1,
    );

  await page.emulateMedia({ media: "print" });
  const svg = page.locator(".mermaid-view svg").first();
  const node = svg.locator("g.node rect").first();
  await expect(node).toHaveCSS("fill", "rgb(245, 245, 245)");
  await expect(node).toHaveCSS("stroke", "rgb(102, 102, 102)");
  await expect(svg.locator(".flowchart-link").first()).toHaveCSS("stroke", "rgb(0, 0, 0)");
  await expect(svg.locator("path.marker").first()).toHaveCSS("fill", "rgb(0, 0, 0)");
  await expect(svg.locator(".edgeLabel rect").first()).toHaveCSS("fill", "rgb(255, 255, 255)");
  await expect(svg.locator(".edgeLabel text").first()).toHaveCSS("fill", "rgb(0, 0, 0)");
  const printed = await page.evaluate(() => {
    const wide = document.querySelector<HTMLElement>(".prose > .wide-content")!;
    const cs = getComputedStyle(wide);
    return {
      wide: Math.round(wide.getBoundingClientRect().width),
      prose: document.querySelector(".prose")!.clientWidth,
      width: cs.width,
      margins: [cs.marginLeft, cs.marginRight],
      toc: getComputedStyle(document.querySelector("aside.toc")!).display,
      handle: getComputedStyle(document.querySelector(".reader-edge")!).display,
      fits:
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    };
  });
  expect(printed.wide).toBe(printed.prose);
  expect(printed.margins).toEqual(["0px", "0px"]);
  expect(printed.toc).toBe("none");
  expect(printed.handle).toBe("none");
  expect(printed.fits).toBe(true);
  const pdf = await page.pdf({ format: "A4" });
  const pages = pdf.toString("latin1").match(/\/Type\s*\/Page\b/g);
  expect(pages, "training fits two A4 pages without an orphan page").toHaveLength(2);
  await page.emulateMedia({ media: null });
});

test('Full reader never renders an empty TOC grid track', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem("sz:user-prefs:v1", JSON.stringify({
      version: 1,
      fontScale: 1,
      leading: 1.8,
      layouts: { reader: { width: "full", measure: 1080 } },
    }));
  });
  await page.goto(gradient);
  await expect(page.locator("html")).toHaveAttribute("data-width", "full");
  const measure = () => page.evaluate(() => {
    const reader = document.querySelector<HTMLElement>(".reader")!;
    const template = getComputedStyle(reader).gridTemplateColumns;
    return {
      tocDisplay: getComputedStyle(document.querySelector("aside.toc")!).display,
      columns: template.split(/\s+/).filter(Boolean).length,
      template,
    };
  });
  // At a 1000px container the compact 931-1092px band shows a real 180px TOC track.
  const at1000 = await measure();
  expect(at1000.tocDisplay).toBe("block");
  expect(at1000.columns, at1000.template).toBe(2);
  await fits(page);

  // Viewport > 1092px with container <= 930px: TOC is display:none and Full must collapse to 1 column.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => {
    localStorage.setItem("sidebar-collapsed", "false");
    localStorage.setItem("sidebar-width", "400");
  });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-width", "full");
  const narrowContainer = await measure();
  expect(await page.evaluate(() => document.querySelector<HTMLElement>(".page-column")!.clientWidth)).toBeLessThanOrEqual(930);
  expect(narrowContainer.tocDisplay).toBe("none");
  expect(narrowContainer.columns, narrowContainer.template).toBe(1);
  await fits(page);
});

test('reader-to-reader mid-drag ClientRouter swap restores startPref before reading prefs', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem("sz:user-prefs:v1", JSON.stringify({
      version: 1,
      fontScale: 1,
      leading: 1.8,
      layouts: { reader: { width: "medium", measure: 740 } },
    }));
  });
  await page.goto(gradient);
  const edge = page.locator('[data-reader-edge="right"]');
  await expect(edge).toBeVisible();
  const box = (await edge.boundingBox())!;
  const x = Math.round(box.x + box.width / 2);
  const y = Math.max(160, Math.ceil(box.y) + 12);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, y);
  await expect.poll(() =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--reader-measure").trim()),
  ).toBe("660px");

  // Trigger a ClientRouter swap while the drag is still live.
  await page.evaluate(() => {
    const link = document.querySelector<HTMLAnchorElement>('a[href="/articles/llm-inference/"]');
    if (link) link.click();
    else {
      const a = document.createElement("a");
      a.href = "/articles/llm-inference/";
      document.body.append(a);
      a.click();
    }
  });
  await expect(page).toHaveURL(/\/articles\/llm-inference\/$/);
  await page.mouse.up();
  await expect(page.locator("html")).not.toHaveAttribute("data-resizing-reader", "");
  await expect(page.locator("html")).not.toHaveAttribute("data-resizing-layout", "");
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--reader-measure").trim()),
  ).toBe("740px");
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem("sz:user-prefs:v1")!).layouts.reader),
  ).toEqual({ width: "medium", measure: 740 });
});
