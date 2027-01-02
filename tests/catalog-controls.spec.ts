import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { iconPaths } from "../src/lib/icons";

const gradient = "/articles/gradient-descent/";
const machineLearning = "/topics/categories/machine-learning/";
const optimizationPath = machineLearning + "optimization/";
const mobile = (page: Page) => page.viewportSize()!.width < 930;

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
    .locator(`#theme-options [role="option"][data-value="${theme}"]`)
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

async function choose(trigger: Locator, value: string) {
  await trigger.click();
  const id = await trigger.getAttribute("aria-controls");
  expect(id).toBeTruthy();
  const panel = trigger.page().locator(`.select-panel[role="listbox"][id="${id}"]`);
  await panel.locator(`[role="option"][data-value="${value}"]`).click();
  await expect(panel).toBeHidden();
  await expect(trigger).toHaveAttribute("value", value);
}

async function openFacets(page: Page) {
  const disclosure = page.locator(".article-filters .facet-disclosure").first();
  if (
    (await disclosure.count()) &&
    !(await disclosure.evaluate((el: HTMLDetailsElement) => el.open))
  )
    await disclosure.locator("> summary").click();
}

async function openTree(page: Page) {
  if (mobile(page)) await page.locator("#sidebar-toggle").click();
  await expect(page.locator("#knowledge-sidebar")).toBeVisible();
}

async function closeTree(page: Page) {
  if (
    mobile(page) &&
    (await page
      .locator("#tree-drawer")
      .evaluate((el: HTMLDialogElement) => el.open))
  )
    await page.keyboard.press("Escape");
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

const articleIds = (page: Page) =>
  page
    .locator(".article-list article:visible")
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute("data-article-id")),
    );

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

function treeBranch(tree: Locator, path: string) {
  return tree.locator(
    `.tree-branch:has(> .branch-row > .branch-link[href="${path}"])`,
  );
}

test("Clear sits outside the sort line and sort-only state keeps it inactive", async ({
  page,
}) => {
  await page.goto("/");
  const tree = page.locator("#knowledge-sidebar");
  await openTree(page);
  await expect(tree.locator(".sort-line #tree-clear")).toHaveCount(0);
  await expect(tree.locator(".sort-line .select-trigger")).toHaveCount(1);
  const treeSort = tree.locator("#tree-sort");
  const treeClear = tree.locator("#tree-clear");
  await expect(treeClear).toBeHidden();
  await expect(tree.locator("#tree-empty")).toBeHidden();
  await choose(treeSort, "oldest");
  await expect(treeSort).toHaveAttribute("value", "oldest");
  await expect(treeClear).toBeHidden();

  await page.goto("/articles/");
  const bar = page.locator("#article-filters");
  const explorerSort = bar.locator(".select-trigger");
  const explorerClear = bar.locator(".clear-filters");
  await expect(explorerClear).toBeDisabled();
  await choose(explorerSort, "oldest");
  await expect(page).toHaveURL(/\/articles\/\?sort=oldest$/);
  await expect(explorerClear).toBeDisabled();

  await openTree(page);
  await choose(tree.locator("#tree-sort"), "oldest");
  await tree.getByRole("searchbox").fill("zzzz");
  await expect(tree.locator("#tree-empty")).toBeVisible();
  await expect(tree.locator("#tree-clear")).toBeVisible();
  await tree.locator("#tree-empty button").click();
  await expect(tree.getByRole("searchbox")).toHaveValue("");
  await expect(tree.locator("#tree-sort")).toHaveAttribute("value", "oldest");
  await expect(tree.locator("#tree-clear")).toBeHidden();
  await expect(tree.locator("#tree-empty")).toBeHidden();

  await tree.getByRole("searchbox").fill("python");
  const pythonMatch = tree.locator(
    '.tree-matches button[data-match-tag="python"]',
  );
  await expect(pythonMatch).toBeVisible();
  await pythonMatch.click();
  const python = tree.locator('[data-tree-tag="python"]');
  await expect(python).toBeVisible();
  await expect(python).toHaveAttribute("aria-pressed", "true");
  await expect(tree.locator("#tree-clear")).toBeVisible();
  await tree.locator("#tree-clear").click();
  await expect(tree.locator("#tree-clear")).toBeHidden();
  await expect(tree.getByRole("searchbox")).toHaveValue("");
  await expect(python).toHaveAttribute("aria-pressed", "false");
  await expect(tree.locator("#tree-sort")).toHaveAttribute("value", "oldest");
  await expect(page).toHaveURL(/\/articles\/\?sort=oldest$/);
});

test("explorer Clear and empty-state Reset preserve sort across URL and history", async ({
  page,
}) => {
  await page.goto("/articles/");
  const bar = page.locator("#article-filters");
  const sort = bar.locator(".select-trigger");
  const query = bar.getByRole("searchbox");
  const clear = bar.locator(".clear-filters");
  await expect(clear).toBeDisabled();
  await choose(sort, "oldest");
  await expect(page).toHaveURL(/\/articles\/\?sort=oldest$/);
  const oldestOrder = await articleIds(page);

  await query.fill("gradient");
  await expect(page).toHaveURL(/\/articles\/\?q=gradient&sort=oldest$/);
  await expect(clear).toBeEnabled();
  await clear.click();
  await expect(page).toHaveURL(/\/articles\/\?sort=oldest$/);
  await expect(query).toHaveValue("");
  await expect(sort).toHaveAttribute("value", "oldest");
  await expect(clear).toBeDisabled();
  expect(await articleIds(page)).toEqual(oldestOrder);

  await query.fill("zzzz");
  await expect(bar.locator(".no-matches")).toBeVisible();
  await expect(clear).toBeEnabled();
  await bar.locator(".reset-filters").click();
  await expect(page).toHaveURL(/\/articles\/\?sort=oldest$/);
  await expect(query).toHaveValue("");
  await expect(sort).toHaveAttribute("value", "oldest");
  await expect(clear).toBeDisabled();
  expect(await articleIds(page)).toEqual(oldestOrder);

  await openFacets(page);
  await bar.locator('[data-category="machine-learning"]').click();
  await bar.locator('[data-tag="optimization"]').click();
  await expect(page).toHaveURL(
    /\/articles\/\?category=machine-learning&tags=optimization&sort=oldest$/,
  );
  await clear.click();
  await expect(page).toHaveURL(/\/articles\/\?sort=oldest$/);
  await expect(bar.locator('[data-category=""]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(bar.locator('[data-tag="optimization"]')).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(sort).toHaveAttribute("value", "oldest");
  expect(await articleIds(page)).toEqual(oldestOrder);

  await page.goto("/articles/?q=training&tags=optimization&sort=oldest");
  await openFacets(page);
  await expect(query).toHaveValue("training");
  await expect(bar.locator('[data-tag="optimization"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(sort).toHaveAttribute("value", "oldest");
  await expect(clear).toBeEnabled();
  await page.evaluate(
    () => history.pushState(null, "", location.pathname + location.search),
  );
  await clear.click();
  await expect(page).toHaveURL(/\/articles\/\?sort=oldest$/);
  await page.goBack();
  await expect(page).toHaveURL(
    /\/articles\/\?q=training&tags=optimization&sort=oldest$/,
  );
  await expect(query).toHaveValue("training");
  await expect(bar.locator('[data-tag="optimization"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(sort).toHaveAttribute("value", "oldest");
});

test("tree hierarchy separates ancestor, current and series states", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(gradient);
  const tree = page.locator("#knowledge-sidebar");
  for (const theme of ["light", "dark"] as const) {
    await closeTree(page);
    await chooseTheme(page, theme);
    await openTree(page);
    const accent = await tokenColor(page, "accent");
    const selectedBg = await tokenColor(page, "nav-selected");
    const hoverBg = await tokenColor(page, "nav-hover");
    const controlHoverBg = await tokenColor(page, "surface-hover");
    const ink = await tokenColor(page, "ink");
    const muted = await tokenColor(page, "muted");
    expect(hoverBg).not.toBe(selectedBg);
    expect(hoverBg).not.toBe(controlHoverBg);

    const rows = tree.locator('.branch-row[data-ancestor="true"]');
    await expect(rows).toHaveCount(3);
    for (const row of await rows.all()) {
      await expect(row).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(row).toHaveCSS("box-shadow", "none");
      const ancestorLink = row.locator(":scope > .branch-link");
      await expect(ancestorLink).toHaveCSS("color", ink);
      await expect(ancestorLink.locator(":scope > svg")).toHaveCSS("color", accent);
      await ancestorLink.hover();
      // Hover paints the whole branch row, never a sub-pill on the link.
      await expect(row).toHaveCSS("background-color", hoverBg);
      await expect(ancestorLink).toHaveCSS(
        "background-color",
        "rgba(0, 0, 0, 0)",
      );
      await expect(ancestorLink).toHaveCSS("color", ink);
      await expect(ancestorLink.locator(":scope > svg")).toHaveCSS(
        "color",
        accent,
      );
    }
    const guideColor = await tokenColor(page, "nav-ancestor-guide");
    const guides = await tree.locator(".branches").evaluateAll((groups) =>
      groups.map((group) => {
        const guide = getComputedStyle(group, "::before");
        return {
          ancestor: group.previousElementSibling!.hasAttribute("data-ancestor"),
          border: getComputedStyle(group).borderInlineStartWidth,
          width: guide.width,
          pointerEvents: guide.pointerEvents,
          color: guide.backgroundColor,
          transition: guide.transitionProperty,
          duration: guide.transitionDuration,
        };
      }),
    );
    for (const guide of guides) {
      expect(guide.border).toBe("0px");
      expect(guide.width).toBe("1px");
      expect(guide.pointerEvents).toBe("none");
      expect(guide.transition).toBe("background-color");
      expect(guide.duration).toBe("0.14s");
      expect(guide.color).toBe(guide.ancestor ? guideColor : "rgba(0, 0, 0, 0)");
    }

    const current = tree.locator(
      '[data-group="categories"] a[data-post="gradient-descent"][aria-current="page"]',
    );
    await expect(current).toHaveCount(1);
    await expect(current).toHaveCSS("transition-property", "background-color, color");
    await expect(current).toHaveCSS("transition-duration", "0.14s, 0.14s");
    await expect(current).toHaveCSS("background-color", selectedBg);
    await expect(current).toHaveCSS("color", accent);
    const restingLeafWeight = await tree
      .locator('[data-group="categories"] a[data-post]:not([aria-current])')
      .first()
      .evaluate((el) => getComputedStyle(el).fontWeight);
    expect(restingLeafWeight).toBe("500");
    await expect(current).toHaveCSS("font-weight", restingLeafWeight);
    await expect(current).toHaveCSS("box-shadow", "none");
    expect(await current.evaluate((el) => getComputedStyle(el, "::before").content))
      .toBe("none");

    const series = tree.locator(
      '[data-group="series"] a[data-post="gradient-descent"][aria-current="page"]',
    );
    await expect(series).toHaveCount(1);
    await expect(series).toHaveClass(/\bseries-leaf\b/);
    await expect(series).toHaveCSS("background-color", selectedBg);
    for (const leaf of [current, series]) {
      await leaf.hover();
      await expect(leaf).toHaveCSS("background-color", selectedBg);
      await expect(leaf.locator(":scope > svg")).toHaveCSS("color", accent);
    }
    await expect(series).toHaveCSS("box-shadow", "none");
    await expect(series).toHaveCSS("font-weight", restingLeafWeight);
    await expect(series).toHaveCSS("color", accent);
    const dot = await series.evaluate((el) => {
      const css = getComputedStyle(el, "::before");
      return {
        content: css.content,
        position: css.position,
        width: css.width,
        height: css.height,
        background: css.backgroundColor,
        radius: css.borderRadius,
      };
    });
    expect(dot.content).not.toBe("none");
    expect(dot.position).toBe("absolute");
    expect(dot.width).toBe("6px");
    expect(dot.height).toBe("6px");
    expect(dot.background).toBe(accent);
    expect(parseFloat(dot.radius)).toBeGreaterThan(0);

    // The absolute dot never shifts the active chapter's icon or title.
    const seriesRow = series.locator("..");
    const siblingSeries = seriesRow.locator(
      'a.series-leaf:not([aria-current="page"])',
    );
    await expect(siblingSeries.first()).toBeVisible();
    const activeIconLeft = (await series.locator(":scope > svg").boundingBox())!.x;
    const siblingIconLeft = (await siblingSeries
      .first()
      .locator(":scope > svg")
      .boundingBox())!.x;
    expect(Math.abs(activeIconLeft - siblingIconLeft)).toBeLessThanOrEqual(0.5);

    const idle = tree.locator(
      '.branch-link[href="/topics/categories/ai-agents/"]',
    );
    const idleRow = idle.locator("..");
    await expect(idle.locator(":scope > svg")).toHaveCSS("color", muted);
    await idle.hover();
    await expect(idleRow).toHaveCSS("background-color", hoverBg);
    await expect(idle).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(idle).toHaveCSS("color", ink);
    // The count shares the link hit area and the whole-row hover tint.
    const countBox = (await idleRow.locator(".number").boundingBox())!;
    await page.mouse.move(
      countBox.x + countBox.width / 2,
      countBox.y + countBox.height / 2,
    );
    await expect(idleRow).toHaveCSS("background-color", hoverBg);
    await expect(idle.locator(":scope > svg")).toHaveCSS("color", ink);
    const pressed = await tokenColor(page, "nav-pressed");
    const otherPost = tree.locator('[data-group="categories"] a[data-post]:not([aria-current])').first();
    await otherPost.hover();
    await expect(otherPost).toHaveCSS("background-color", hoverBg);
    for (const target of [idleRow, otherPost]) {
      await target.hover();
      await page.mouse.down();
      try {
        await expect(target).toHaveCSS("background-color", pressed);
        await expect(target).toHaveCSS("transform", "none");
        await expect(target).toHaveCSS("box-shadow", "none");
      } finally {
        await page.mouse.move(2, 2);
        await page.mouse.up();
      }
    }
    await idleRow.locator(":scope > .twisty").hover();
    await expect(idleRow).toHaveCSS("background-color", hoverBg);
    await expect(idleRow.locator(":scope > .twisty")).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
    const headButton = tree.locator("#tree-reveal");
    await headButton.hover();
    await expect(headButton).toHaveCSS("background-color", controlHoverBg);
    await expect(headButton).toHaveCSS("color", ink);
    const tagButton = tree.locator('[data-tree-tag="deep-learning"]').first();
    await tagButton.hover();
    await expect(tagButton).toHaveCSS("background-color", controlHoverBg);
    await expect(tagButton).toHaveCSS("color", ink);
    await page.mouse.move(2, 2);
  }
});

test("nested tree rows respond to controls and leave the indent gutter inert", async ({
  page,
}) => {
  await page.goto(gradient);
  await openTree(page);
  const branch = treeBranch(page.locator("#knowledge-sidebar"), optimizationPath);
  const row = branch.locator(":scope > .branch-row");
  const twisty = row.locator(".twisty");
  const link = row.locator(".branch-link");
  const hover = await tokenColor(page, "nav-hover");
  const muted = await tokenColor(page, "muted");
  const expectInertGutter = async () => {
    // Let any unintended hover or press transition reach its final color.
    await row.evaluate(async (el) => {
      await Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished));
    });
    await expect(row).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(twisty).toHaveCSS("color", muted);
  };
  for (const control of [twisty, link, link.locator(".number")]) {
    await control.hover();
    await expect(row).toHaveCSS("background-color", hover);
    await expect(twisty).toHaveCSS("color", await tokenColor(page, "ink"));
    await row.hover({ position: { x: 3, y: 12 } });
    expect(await row.evaluate((el) => el.matches(":hover") && !el.querySelector(":hover")))
      .toBe(true);
    await expectInertGutter();
  }
  await page.mouse.down();
  try {
    expect(await row.evaluate((el) => el.matches(":active"))).toBe(true);
    await expectInertGutter();
  } finally {
    await page.mouse.up();
  }
  await expect(twisty).toHaveAttribute("aria-expanded", "true");
  await expect(page).toHaveURL(gradient);
});

for (const pointer of ["coarse", "fine"] as const) {
  test.describe(`large screen with a ${pointer} pointer`, () => {
    test.use({ hasTouch: pointer === "coarse", viewport: { width: 1280, height: 900 } });

    test("tree rows respect the primary pointer", async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("sidebar-width", "420"));
      await page.goto(gradient);
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate((type) => matchMedia(`(pointer: ${type})`).matches, pointer)).toBe(true);
      const tree = page.locator("#knowledge-sidebar");
      for (const selector of [".twisty", ".branch-link", "[data-post]:not([hidden])"]) {
        const heights = await tree.locator(selector).evaluateAll((nodes) =>
          nodes.map((node) => node.getBoundingClientRect().height),
        );
        expect(heights.length).toBeGreaterThan(0);
        // Wrapped titles may take two lines even with a mouse.
        expect(Math.min(...heights), selector).toBe(pointer === "coarse" ? 44 : 32);
      }
      if (pointer === "coarse") {
        await tree.locator("#tree-filter").fill("unmatched");
        await tree.locator("#tree-reveal").click();
        for (const button of await tree.locator(".tree-head button:visible, #tree-locate-clear").all())
          expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
    });
  });
}

test.describe("touch input", () => {
  test.use({ hasTouch: true });

  test("coarse pointers do not leave hover fills on tree rows", async ({ page }) => {
    await page.goto(gradient);
    await openTree(page);
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
    const tree = page.locator("#knowledge-sidebar");
    for (const row of [
      tree.locator(".branch-row[data-ancestor]").first(),
      tree.locator("[data-post]:not([aria-current])").first(),
    ]) {
      await row.hover();
      expect(await row.evaluate((el) => el.matches(":hover"))).toBe(true);
      await expect(row).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    }
  });
});

test("tree surfaces share column edges and keep guides clear of icons and dots", async ({
  page,
}) => {
  await page.goto(gradient);
  await openTree(page);
  const tree = page.locator("#knowledge-sidebar");
  await page.evaluate(() => document.fonts.ready);
  for (const width of mobile(page) ? [390, 331, 320] : [220, 268, 320, 420]) {
    if (mobile(page)) {
      await page.setViewportSize({ width, height: 844 });
    } else {
      await page.evaluate((width) => {
        document.documentElement.style.setProperty("--sidebar-width", width + "px");
      }, width);
      await expect(tree).toHaveCSS("width", width + "px");
    }
    const metrics = await tree.evaluate((rail) => {
      const column = rail.querySelector("[data-group]")!.getBoundingClientRect();
      const errors: string[] = [];
      const depths = new Set<number>();
      const check = (el: Element, key: string, actual: number, expected: number) => {
        if (Math.abs(actual - expected) > 0.5 || !Number.isFinite(actual))
          errors.push(`${el.textContent?.trim()} ${key}: ${actual} vs ${expected}`);
      };
      for (const row of rail.querySelectorAll(".branch-row, [data-post]")) {
        const rect = row.getBoundingClientRect();
        check(row, "left", rect.left, column.left);
        check(row, "right", rect.right, column.right);
        const depth = Number(getComputedStyle(row).getPropertyValue("--depth"));
        const leaf = row.hasAttribute("data-post");
        depths.add(depth + Number(leaf));
        if (!leaf) {
          const twisty = row.querySelector(".twisty")!.getBoundingClientRect();
          const link = row.querySelector(".branch-link")!.getBoundingClientRect();
          check(row, "twisty height", twisty.height, rect.height);
          check(row, "link height", link.height, rect.height);
          check(row, "controls meet", twisty.right, link.left);
          check(row, "link end", link.right, rect.right);
          const guide = getComputedStyle(row.nextElementSibling!, "::before");
          check(row, "guide", parseFloat(guide.left), twisty.left - rect.left + twisty.width / 2);
          const parent = row.parentElement!.closest(".branches");
          if (parent) {
            const line = getComputedStyle(parent, "::before");
            const right = parent.getBoundingClientRect().left + parseFloat(line.left) + parseFloat(line.width);
            if (!(right <= twisty.left))
              errors.push(`${row.textContent?.trim()} parent guide ends at ${right}, twisty starts at ${twisty.left}`);
          }
          continue;
        }
        const icon = row.querySelector("svg")!.getBoundingClientRect();
        const guide = getComputedStyle(row.parentElement!, "::before");
        const guideRight = rect.left + parseFloat(guide.left) + parseFloat(guide.width);
        if (icon.left <= guideRight) errors.push("document touches parent guide");
        if (row.matches('.series-leaf[aria-current="page"]')) {
          const dot = getComputedStyle(row, "::before");
          const dotLeft = rect.left + parseFloat(dot.left);
          if (dotLeft <= guideRight || dotLeft + parseFloat(dot.width) >= icon.left)
            errors.push("chapter dot touches guide or document");
          check(row, "dot center", rect.top + parseFloat(dot.top) + 3, icon.top + icon.height / 2);
        }
      }
      return { depths: [...depths].sort(), errors };
    });
    expect(metrics.depths).toEqual([0, 1, 2]);
    expect(metrics.errors, `${width}px tree geometry`).toEqual([]);
    const nested = tree.locator(".nested > .branch-row").first();
    const indent = mobile(page) ? "18.4px" : width < 320 ? "11.52px" : "13.6px";
    await expect(nested).toHaveCSS("padding-inline-start", indent);
  }
  if (!mobile(page)) {
    // A local desktop redeclaration would mask changes to the root token.
    await page.evaluate(() => document.documentElement.style.setProperty("--tree-indent", "1rem"));
    await expect(tree.locator(".nested > .branch-row").first())
      .toHaveCSS("padding-inline-start", "16px");
  }
});

test("keyboard focus stays inside each tree control", async ({ page }) => {
  await page.goto(gradient);
  await openTree(page);
  const branch = treeBranch(page.locator("#knowledge-sidebar"), optimizationPath);
  const accent = await tokenColor(page, "accent");
  await page.keyboard.press("Tab");
  await branch.locator(".twisty").focus();
  for (const target of [
    branch.locator(".twisty"),
    branch.locator(".branch-link"),
    branch.locator("[data-post]").first(),
  ]) {
    await expect(target).toBeFocused();
    await expect(target).toHaveCSS("position", "relative");
    await expect(target).toHaveCSS("z-index", "2");
    await expect(target).toHaveCSS("outline-width", "2px");
    await expect(target).toHaveCSS("outline-style", "solid");
    await expect(target).toHaveCSS("outline-color", accent);
    await expect(target).toHaveCSS("outline-offset", "-2px");
    await page.keyboard.press("Tab");
  }
});

test("collapse all and reveal current persist across reload and navigation", async ({
  page,
}) => {
  await page.goto(gradient);
  const tree = page.locator("#knowledge-sidebar");
  await openTree(page);
  const branches = tree.locator(".tree-branch > .branches");
  await tree.locator("#tree-collapse-all").click();
  await expect(tree.locator('.twisty[aria-expanded="true"]')).toHaveCount(0);
  expect(
    await branches.evaluateAll((els) =>
      els.every((el) => (el as HTMLElement).hidden),
    ),
  ).toBe(true);
  const storedAfterCollapse = (await page.evaluate(() =>
    JSON.parse(localStorage.getItem("sz:tree-folders:v1") || "[]"),
  )) as string[];
  expect(Array.isArray(storedAfterCollapse)).toBe(true);
  expect(storedAfterCollapse.length).toBeGreaterThan(0);

  await page.reload();
  await openTree(page);
  expect(
    await branches.evaluateAll((els) =>
      els.every((el) => (el as HTMLElement).hidden),
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("sz:tree-folders:v1") || "[]"),
    ),
  ).toEqual(storedAfterCollapse);

  await closeTree(page);
  if (mobile(page)) await page.locator("#menu").click();
  await page.locator('#nav a[href="/articles/"]').click();
  await expect(page).toHaveURL(/\/articles\/$/);
  await openTree(page);
  expect(
    await branches.evaluateAll((els) =>
      els.every((el) => (el as HTMLElement).hidden),
    ),
  ).toBe(true);
  await closeTree(page);

  await page
    .locator('#article-list h2 a[href="/articles/gradient-descent/"]')
    .click();
  await expect(page).toHaveURL(/\/articles\/gradient-descent\/$/);
  await openTree(page);
  await tree.locator("#tree-reveal").click();
  const current = tree.locator(
    '[data-group="categories"] a[data-post="gradient-descent"][aria-current="page"]',
  );
  await expect(current).toBeVisible();
  await expect(current).toBeInViewport({ ratio: 1 });
  for (const path of [machineLearning, optimizationPath, "/series/neural-optimization/"])
    await expect(
      treeBranch(tree, path).locator(":scope > .branch-row > .twisty"),
    ).toHaveAttribute("aria-expanded", "true");
  const storedAfterReveal = (await page.evaluate(() =>
    JSON.parse(localStorage.getItem("sz:tree-folders:v1") || "[]"),
  )) as string[];
  expect(storedAfterReveal.length).toBeLessThan(storedAfterCollapse.length);
  await expect(
    treeBranch(tree, "/topics/categories/ai-agents/").locator(
      ":scope > .branch-row > .twisty",
    ),
  ).toHaveAttribute("aria-expanded", "false");

  await page.reload();
  await openTree(page);
  for (const path of [machineLearning, optimizationPath, "/series/neural-optimization/"])
    await expect(
      treeBranch(tree, path).locator(":scope > .branch-row > .twisty"),
    ).toHaveAttribute("aria-expanded", "true");
  await expect(
    treeBranch(tree, "/topics/categories/ai-agents/").locator(
      ":scope > .branch-row > .twisty",
    ),
  ).toHaveAttribute("aria-expanded", "false");
});

test("tree filter auto-expansion restores persisted collapsed folders", async ({
  page,
}) => {
  await page.goto("/articles/");
  const tree = page.locator("#knowledge-sidebar");
  await openTree(page);
  await tree.locator("#tree-collapse-all").click();
  const stored = await page.evaluate(() =>
    localStorage.getItem("sz:tree-folders:v1"),
  );
  expect(stored).toBeTruthy();
  await expect(tree.locator('.twisty[aria-expanded="true"]')).toHaveCount(0);

  const input = tree.getByRole("searchbox");
  await input.fill("optimization");
  const ml = treeBranch(tree, machineLearning);
  await expect(ml.locator(":scope > .branches")).toBeVisible();
  await expect(ml.locator(":scope > .branch-row > .twisty")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  expect(
    await page.evaluate(() => localStorage.getItem("sz:tree-folders:v1")),
  ).toBe(stored);

  await tree.locator("#tree-clear").click();
  await expect(input).toHaveValue("");
  expect(await tree.locator('.twisty[aria-expanded="true"]').count()).toBe(0);
  expect(
    await page.evaluate(() => localStorage.getItem("sz:tree-folders:v1")),
  ).toBe(stored);
});

test("folder icons toggle open and closed paths across tree controls", async ({
  page,
}) => {
  const openD = iconPaths["folder-open"];
  const closedD = iconPaths.folder;
  const bookD = iconPaths["book-open"];
  await page.goto(gradient);
  await openTree(page);
  const tree = page.locator("#knowledge-sidebar");
  const top = treeBranch(tree, machineLearning);
  const nested = treeBranch(tree, optimizationPath);
  const other = treeBranch(tree, "/topics/categories/ai-agents/");
  const seriesBranch = treeBranch(tree, "/series/neural-optimization/");
  const iconD = (branch: Locator) =>
    branch
      .locator(":scope > .branch-row > .branch-link > svg > path")
      .getAttribute("d");
  const expectFolder = async (branch: Locator, open: boolean) => {
    await expect(
      branch.locator(":scope > .branch-row > .branch-link > svg"),
    ).toHaveCount(1);
    await expect(branch).toHaveAttribute("data-open", String(open));
    expect(await iconD(branch)).toBe(open ? openD : closedD);
  };

  await expectFolder(top, true);
  await expectFolder(nested, true);
  await top.locator(":scope > .branch-row > .twisty").click();
  await expectFolder(top, false);
  await top.locator(":scope > .branch-row > .twisty").click();
  await expectFolder(top, true);
  await nested.locator(":scope > .branch-row > .twisty").click();
  await expectFolder(nested, false);
  await nested.locator(":scope > .branch-row > .twisty").click();
  await expectFolder(nested, true);

  // Series branches render the book glyph and keep it across collapse/expand.
  await expect(seriesBranch).toHaveAttribute("data-series", "true");
  await expect(top).not.toHaveAttribute("data-series", "true");
  expect(await iconD(seriesBranch)).toBe(bookD);
  await seriesBranch.locator(":scope > .branch-row > .twisty").click();
  await expect(seriesBranch).toHaveAttribute("data-open", "false");
  await expect(
    seriesBranch.locator(":scope > .branch-row > .branch-link > svg"),
  ).toHaveCount(1);
  expect(await iconD(seriesBranch)).toBe(bookD);
  await seriesBranch.locator(":scope > .branch-row > .twisty").click();
  await expect(seriesBranch).toHaveAttribute("data-open", "true");
  expect(await iconD(seriesBranch)).toBe(bookD);

  await tree.locator("#tree-collapse-all").click();
  for (const branch of [top, nested, other]) await expectFolder(branch, false);
  expect(
    await tree
      .locator('[data-group="categories"] .branch-link > svg > path')
      .evaluateAll(
        (els, d) => els.every((el) => el.getAttribute("d") === d),
        closedD,
      ),
  ).toBe(true);
  expect(
    await tree
      .locator('[data-group="series"] .branch-link > svg > path')
      .evaluateAll(
        (els, d) => els.every((el) => el.getAttribute("d") === d),
        bookD,
      ),
  ).toBe(true);

  await tree.locator("#tree-reveal").click();
  await expectFolder(top, true);
  await expectFolder(nested, true);
  await expectFolder(other, false);
  expect(await iconD(seriesBranch)).toBe(bookD);

  // Filter auto-expansion also syncs icons without rewriting saved state.
  await tree.locator("#tree-collapse-all").click();
  await tree.getByRole("searchbox").fill("gradient");
  await expectFolder(top, true);
  await expectFolder(nested, true);
  await tree.locator("#tree-clear").click();
  await expectFolder(top, false);

  await treeBranch(tree, machineLearning)
    .locator(":scope > .branch-row > .branch-link")
    .click();
  await expect(page).toHaveURL(machineLearning);
  await openTree(page);
  const currentBranch = treeBranch(tree, machineLearning).locator(
    ":scope > .branch-row > .branch-link[aria-current='page']",
  );
  await expect(currentBranch).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
  const currentRow = treeBranch(tree, machineLearning).locator(
    ":scope > .branch-row",
  );
  await expect(currentRow).toHaveCSS(
    "background-color",
    await tokenColor(page, "nav-selected"),
  );
  await expect(currentRow).toHaveCSS("box-shadow", "none");
  expect(await currentRow.evaluate((el) => getComputedStyle(el, "::before").content))
    .toBe("none");
  await currentBranch.hover();
  await expect(currentRow).toHaveCSS("background-color", await tokenColor(page, "nav-selected"));
  await expect(currentBranch).toHaveCSS("color", await tokenColor(page, "accent"));
  // Constant weight on current: matches resting links of the same level.
  await expect(currentBranch).toHaveCSS("font-weight", "600");
  await expect(
    other.locator(":scope > .branch-row > .branch-link"),
  ).toHaveCSS(
    "font-weight",
    await currentBranch.evaluate((el) => getComputedStyle(el).fontWeight),
  );
  await expect(currentBranch.locator(":scope > svg")).toHaveCSS(
    "color",
    await tokenColor(page, "accent"),
  );

  await page.goto(optimizationPath);
  await openTree(page);
  await expect(
    treeBranch(tree, optimizationPath).locator(
      ":scope > .branch-row > .branch-link",
    ),
  ).toHaveCSS("font-weight", "550");
});

function unsettledBranches(tree: Locator) {
  return tree.locator(".branches").evaluateAll((nodes: HTMLElement[]) =>
    nodes.filter((node) => {
      const folder = node.parentElement!;
      const open = folder.dataset.open === "true";
      const twisty = folder.querySelector(":scope > .branch-row > .twisty")!;
      const { overflow, height, marginBottom, opacity, transform } = node.style;
      return twisty.getAttribute("aria-expanded") !== String(open) ||
        node.hidden !== !open || node.inert !== !open ||
        node.getAnimations().length || overflow || height || marginBottom || opacity || transform;
    }).map((node) => node.id),
  );
}

test("locate prefers the category after expansion and falls back to a visible series link", async ({ page }) => {
  await page.setViewportSize({ ...page.viewportSize()!, height: 330 });
  await page.goto(gradient);
  await openTree(page);
  const tree = page.locator("#knowledge-sidebar");
  const category = tree.locator('[data-group="categories"] a[aria-current="page"]');
  const series = tree.locator('[data-group="series"] a[aria-current="page"]');
  const reveal = tree.locator("#tree-reveal");
  await tree.locator("#tree-collapse-all").click();
  await expect(category).toBeHidden();
  await reveal.click();
  await expect.poll(() => unsettledBranches(tree)).toEqual([]);
  await expect(category).toBeInViewport({ ratio: 1 });
  await expect(series).toBeVisible();

  await tree.evaluate((rail) => { rail.scrollTop = 0; });
  await expect(category).not.toBeInViewport();
  await reveal.click();
  await expect(category).toBeInViewport({ ratio: 1 });
  await category.evaluate((link) => { link.style.visibility = "hidden"; });
  await tree.evaluate((rail) => { rail.scrollTop = 0; });
  await expect(series).not.toBeInViewport();
  await reveal.click();
  await expect(series).toBeInViewport({ ratio: 1 });
});

for (const [path, query] of [
  ["/topics/categories/ai-agents/", "optimization"],
  [optimizationPath, "reliable"],
  ["/series/neural-optimization/", "reliable"],
]) {
  test(`locate preserves collapsed folders for a filtered overview at ${path}`, async ({ page }) => {
    await page.setViewportSize({ ...page.viewportSize()!, height: 330 });
    await page.goto(path);
    await openTree(page);
    const tree = page.locator("#knowledge-sidebar");
    const reveal = tree.locator("#tree-reveal");
    const input = tree.locator("#tree-filter");
    const current = tree.locator('a.branch-link[aria-current="page"]');
    const status = tree.locator("#tree-locate-status");
    const message = status.locator("#tree-locate-message");
    const saved = () => page.evaluate(() =>
      JSON.parse(localStorage.getItem("sz:tree-folders:v1") || "[]"),
    );
    await tree.locator("#tree-collapse-all").click();
    const before = await saved();
    expect(before).toContain(path);
    await input.fill(query);
    await expect(current).toBeHidden();
    await reveal.click();
    await expect(status).toBeVisible();
    await expect(message).toHaveText("Active filters hide the current page.");
    await expect(input).toHaveValue(query);
    expect(await saved()).toEqual(before);

    await status.locator("#tree-locate-clear").click();
    await expect(reveal).toBeFocused();
    await expect(input).toHaveValue("");
    await expect(status).toBeHidden();
    await expect(message).toBeEmpty();
    await expect.poll(() => unsettledBranches(tree)).toEqual([]);
    await expect(current).toBeInViewport({ ratio: 1 });
  });
}

test("locate preserves filters until explicit clearing and follows ClientRouter navigation", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("sidebar-width", "220"));
  await page.goto("/");
  await openTree(page);
  const tree = page.locator("#knowledge-sidebar");
  const reveal = tree.locator("#tree-reveal");
  const status = tree.locator("#tree-locate-status");
  const clear = tree.locator("#tree-locate-clear");
  const input = tree.locator("#tree-filter");
  await expect(reveal).toBeDisabled();
  await tree.evaluate((rail) => { rail.dataset.persistCheck = "home"; });
  await tree.locator('[data-group="categories"] [data-post="gradient-descent"]').click();
  await expect(page).toHaveURL(gradient);
  await openTree(page);
  await expect(tree).toHaveAttribute("data-persist-check", "home");
  await expect(reveal).toBeEnabled();
  await tree.locator("#tree-collapse-all").click();
  const tag = tree.locator("[data-tree-tag]:visible").first();
  await tag.click();
  await input.fill("unmatched");
  await reveal.click();
  await expect(input).toHaveValue("unmatched");
  await expect(tree.locator('[data-tree-tag][aria-pressed="true"]')).toHaveCount(1);
  const message = status.locator("#tree-locate-message");
  await expect(message).toHaveRole("status");
  await expect(message).toHaveAttribute("aria-live", "polite");
  await expect(message).toHaveText("Active filters hide the current page.");
  await expect(clear).toHaveAccessibleName("Clear filters & locate");
  expect(await tree.evaluate((rail) => rail.scrollWidth <= rail.clientWidth)).toBe(true);
  if (mobile(page)) expect((await clear.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await closeTree(page);
  await switchLanguage(page);
  await openTree(page);
  await expect(message).toHaveText("当前筛选条件隐藏了此页。");
  await expect(clear).toHaveAccessibleName("清除筛选并定位");
  await input.fill("still unmatched");
  await expect(status).toBeHidden();
  await reveal.click();
  await clear.click();
  await expect(reveal).toBeFocused();
  await expect(input).toHaveValue("");
  await expect(tree.locator('[data-tree-tag][aria-pressed="true"]')).toHaveCount(0);
  await expect(status).toBeHidden();
  await expect.poll(() => unsettledBranches(tree)).toEqual([]);
  await expect(tree.locator('[data-group="categories"] a[aria-current="page"]')).toBeInViewport({ ratio: 1 });
  await input.fill("unmatched");
  await reveal.click();
  await expect(status).toBeVisible();
  await closeTree(page);
  await page.goBack();
  await expect(page).toHaveURL("/");
  await openTree(page);
  await expect(reveal).toBeDisabled();
  await expect(status).toBeHidden();
  await expect(input).toHaveValue("unmatched");
});

test("reveal current animates all newly opened levels before scrolling only the rail", async ({
  page,
}) => {
  await page.setViewportSize({ ...page.viewportSize()!, height: 400 });
  await page.goto(gradient);
  await page.evaluate(() => window.scrollTo({ top: 200, behavior: "instant" }));
  await openTree(page);
  const tree = page.locator("#knowledge-sidebar");
  await tree.locator("#tree-collapse-all").click();
  const before = await tree.evaluate((rail) => {
    rail.scrollTop = 0;
    return window.scrollY;
  });
  const durations = await tree.evaluate((rail) => {
    rail.querySelector<HTMLButtonElement>("#tree-reveal")!.click();
    return Array.from(rail.querySelectorAll('.branches:has(a[aria-current="page"])'),
      (node) => node.getAnimations().map((a) => a.effect!.getTiming().duration));
  });
  expect(durations).toEqual([[180], [180], [180]]);
  await expect.poll(() => unsettledBranches(tree)).toEqual([]);
  const current = tree.locator('[data-group="categories"] a[data-post][aria-current="page"]');
  await expect(current).toBeInViewport({ ratio: 1 });
  expect(await tree.evaluate((rail) => rail.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  await tree.evaluate((rail) => {
    rail.scrollTop = 0;
    rail.querySelector<HTMLButtonElement>("#tree-reveal")!.click();
  });
  expect(await unsettledBranches(tree)).toEqual([]);
  await expect(current).toBeInViewport({ ratio: 1 });
});

test("tree icons use the shared scale and rows retain their type hierarchy", async ({
  page,
}) => {
  await page.goto(gradient);
  await openTree(page);
  const tree = page.locator("#knowledge-sidebar");
  const folder = treeBranch(tree, machineLearning).locator(":scope > .branch-row");
  const nested = treeBranch(tree, optimizationPath).locator(":scope > .branch-row");
  const leaf = tree.locator("[data-post]").first();
  const count = folder.locator(".number");
  await expect(folder.locator(".branch-link")).toHaveCSS("font-weight", "600");
  await expect(nested.locator(".branch-link")).toHaveCSS("font-weight", "550");
  await expect(leaf).toHaveCSS("font-weight", "500");
  await expect(count).toHaveCSS("color", await tokenColor(page, "muted"));
  await expect(count).toHaveCSS("font-variant-numeric", "tabular-nums");
  for (const row of [folder, nested, leaf]) {
    await expect(row).toHaveCSS("border-radius", "8px");
  }
  const sizes = async (xs: number, sm: number, md: number) => {
    for (const [selector, size] of [
      [".twisty svg", xs],
      ['[data-group="categories"] .branch-link > svg', sm],
      ['[data-series="true"] .branch-link > svg', sm],
      ["[data-post] > svg", 15],
      [".tree-head button svg", md],
    ] as const) {
      const icon = tree.locator(selector).first();
      await expect(icon).toHaveCSS("width", size + "px");
      await expect(icon).toHaveCSS("height", size + "px");
    }
  };
  await sizes(14, 16, 18);
  await tree.evaluate((rail) => {
    rail.style.setProperty("--icon-xs", "13px");
    rail.style.setProperty("--icon-sm", "17px");
    rail.style.setProperty("--icon-md", "19px");
  });
  await sizes(13, 17, 19);
});

test("tree rows use compact desktop density, first-line alignment and 44px mobile targets", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(gradient);
  await openTree(page);
  const tree = page.locator("#knowledge-sidebar");
  const agents = treeBranch(tree, "/topics/categories/ai-agents/");
  const row = agents.locator(":scope > .branch-row");
  const rowBox = (await row.boundingBox())!;
  expect(rowBox.height).toBeGreaterThanOrEqual(32);
  expect(rowBox.height).toBeLessThanOrEqual(36);
  await expect(agents.locator(":scope > .branches")).toHaveCSS(
    "margin-bottom",
    "3.2px",
  );

  // Chevron, folder icon and doc icon all center on the first text line box.
  const centers = await agents.evaluate((branch) => {
    const relMid = (el: Element, container: Element) => {
      const r = el.getBoundingClientRect();
      return (
        r.top +
        r.height / 2 -
        container.getBoundingClientRect().top
      );
    };
    const rowEl = branch.querySelector<HTMLElement>(":scope > .branch-row")!;
    const post = branch.querySelector<HTMLElement>(
      ':scope > .branches > [data-post]:not([hidden])',
    )!;
    const link = rowEl.querySelector<HTMLElement>(":scope > .branch-link")!;
    return {
      twistyIcon: relMid(
        rowEl.querySelector(":scope > .twisty svg")!,
        rowEl,
      ),
      linkIcon: relMid(link.querySelector(":scope > svg")!, rowEl),
      leafIcon: relMid(post.querySelector(":scope > svg")!, post),
      textRelToLink: (() => {
        const range = document.createRange();
        range.selectNodeContents(link.querySelector(":scope > .branch-name")!);
        const rect = range.getClientRects()[0];
        return (
          rect.top + rect.height / 2 - link.getBoundingClientRect().top
        );
      })(),
    };
  });
  expect(Math.abs(centers.twistyIcon - centers.linkIcon)).toBeLessThanOrEqual(
    0.5,
  );
  expect(Math.abs(centers.leafIcon - centers.linkIcon)).toBeLessThanOrEqual(0.5);
  expect(
    Math.abs(centers.textRelToLink - centers.linkIcon),
  ).toBeLessThanOrEqual(2);

  await page.setViewportSize({ width: 390, height: 844 });
  await openTree(page);
  const metrics = await agents.evaluate((branch) => {
    const twisty = branch.querySelector<HTMLElement>(
      ":scope > .branch-row > .twisty",
    )!;
    const link = branch.querySelector<HTMLElement>(
      ":scope > .branch-row > .branch-link",
    )!;
    const leaf = branch.querySelector<HTMLElement>("[data-post]")!;
    const twistySvg = twisty.querySelector("svg")!.getBoundingClientRect();
    const linkSvg = link.querySelector("svg")!.getBoundingClientRect();
    return {
      twistyW: twisty.getBoundingClientRect().width,
      twistyH: twisty.getBoundingClientRect().height,
      linkH: link.getBoundingClientRect().height,
      leafH: leaf.getBoundingClientRect().height,
      chevronGap: linkSvg.left - twistySvg.right,
    };
  });
  expect(metrics.twistyW).toBeGreaterThanOrEqual(24);
  expect(metrics.twistyH).toBeGreaterThanOrEqual(44);
  expect(metrics.linkH).toBeGreaterThanOrEqual(44);
  expect(metrics.leafH).toBeGreaterThanOrEqual(44);
  expect(metrics.chevronGap).toBeLessThan(20);
});

test("tree disclosures animate height and margin in both directions and protect focus", async ({
  page,
}) => {
  await page.goto(gradient);
  await openTree(page);
  const tree = page.locator("#knowledge-sidebar");
  const branch = treeBranch(tree, machineLearning);
  for (const open of [false, true]) {
    const state = await branch.evaluate((folder, open) => {
      const button = folder.querySelector<HTMLButtonElement>(".twisty")!;
      const node = folder.querySelector<HTMLElement>(":scope > .branches")!;
      const child = node.querySelector<HTMLElement>("[data-post]")!;
      if (!open) child.focus();
      const startedInside = child === document.activeElement;
      button.click();
      if (!open) child.focus();
      const [animation] = node.getAnimations();
      const effect = animation.effect as KeyframeEffect;
      const frames = effect.getKeyframes();
      return {
        startedInside, onButton: document.activeElement === button,
        hidden: node.hidden, inert: node.inert, overflow: getComputedStyle(node).overflow,
        running: animation.playState, duration: effect.getTiming().duration,
        easing: effect.getTiming().easing,
        frames: frames.map(({ height, marginBottom, opacity, transform }) =>
          [parseFloat(String(height)), parseFloat(String(marginBottom)), Number(opacity), transform]),
      };
    }, open);
    expect(state).toMatchObject({
      startedInside: !open, onButton: true, hidden: false, inert: !open,
      overflow: "clip", running: "running", duration: open ? 180 : 140,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    });
    const [closed, expanded] = open ? state.frames : state.frames.reverse();
    expect(closed).toEqual([0, 0, 0, open ? "translateY(-3px)" : "translateY(-2px)"]);
    expect(expanded[0]).toBeGreaterThan(0);
    expect(expanded[1]).toBeCloseTo(3.2);
    expect(expanded[2]).toBe(1);
    await expect.poll(() => unsettledBranches(tree)).toEqual([]);
    await expect(branch).toHaveAttribute("data-open", String(open));
  }
});

test("rapid tree reversals resume from the live frame and persist the final intent", async ({
  page,
}) => {
  await page.goto(gradient);
  await openTree(page);
  const tree = page.locator("#knowledge-sidebar");
  const branch = treeBranch(tree, machineLearning);
  for (const open of [true, false]) {
    if (!open) await tree.locator("#tree-collapse-all").click();
    const result = await branch.evaluate((folder) => {
      const button = folder.querySelector<HTMLButtonElement>(".twisty")!;
      const node = folder.querySelector<HTMLElement>(":scope > .branches")!;
      function snapshot() {
        const css = getComputedStyle(node);
        return [node.getBoundingClientRect().height, parseFloat(css.marginBottom),
          parseFloat(css.opacity), new DOMMatrix(css.transform).m42];
      }
      button.click();
      const [previous] = node.getAnimations();
      previous.pause();
      previous.currentTime = 32;
      const before = snapshot();
      button.click();
      const [next] = node.getAnimations();
      return {
        before, after: snapshot(), oldState: previous.playState,
        duration: next.effect!.getTiming().duration, inert: node.inert,
      };
    });
    expect(result.before[0]).toBeGreaterThan(0);
    expect(result.before[2]).toBeGreaterThan(0);
    expect(result.before[2]).toBeLessThan(1);
    result.after.forEach((value, index) => expect(value).toBeCloseTo(result.before[index], 1));
    expect(result.oldState).toBe("idle");
    expect(result.duration).toBe(open ? 180 : 140);
    expect(result.inert).toBe(!open);
    await expect.poll(() => unsettledBranches(tree)).toEqual([]);
    await expect(branch).toHaveAttribute("data-open", String(open));
    const stored: string[] = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("sz:tree-folders:v1")!),
    );
    expect(stored.includes(machineLearning)).toBe(!open);
  }
});

async function pauseDisclosure(branch: Locator) {
  await branch.evaluate((folder) => {
    folder.querySelector<HTMLButtonElement>(".twisty")!.click();
    const [animation] = folder.querySelector(":scope > .branches")!.getAnimations();
    animation.pause();
    animation.currentTime = 40;
  });
}

test("reveal current reverses a closing parent and settles both nested disclosures", async ({
  page,
}) => {
  await page.goto(gradient);
  await openTree(page);
  const tree = page.locator("#knowledge-sidebar");
  const parent = treeBranch(tree, machineLearning);
  const child = treeBranch(tree, optimizationPath);
  await pauseDisclosure(child);
  await pauseDisclosure(parent);

  const reveal = await parent.evaluate((folder) => {
    const outer = folder.querySelector<HTMLElement>(":scope > .branches")!;
    const inner = outer.querySelector<HTMLElement>(".tree-branch > .branches")!;
    const before = outer.getBoundingClientRect().height;
    document.getElementById("tree-reveal")!.click();
    return {
      before,
      after: outer.getBoundingClientRect().height,
      motion: [outer, inner].map((node) => ({
        overflow: node.style.overflow,
        durations: node.getAnimations().map((a) => a.effect!.getTiming().duration),
      })),
    };
  });
  expect(reveal.before).toBeGreaterThan(0);
  expect(reveal.after).toBeCloseTo(reveal.before, 1);
  expect(reveal.motion).toEqual([
    { overflow: "clip", durations: [180] },
    { overflow: "clip", durations: [180] },
  ]);
  await expect.poll(() => unsettledBranches(parent)).toEqual([]);
  for (const branch of [parent, child])
    await expect(branch.locator(":scope > .branch-row > .twisty"))
      .toHaveAttribute("aria-expanded", "true");
});

test("tree filters, bulk actions, storage and ClientRouter settle paused disclosures", async ({
  page, context,
}) => {
  await page.goto(gradient);
  await openTree(page);
  const tree = page.locator("#knowledge-sidebar");
  const branch = treeBranch(tree, machineLearning);
  expect(await unsettledBranches(tree)).toEqual([]);
  for (const query of ["gradient", "zzzz-no-matches"]) {
    await pauseDisclosure(branch);
    await tree.getByRole("searchbox").fill(query);
    expect(await unsettledBranches(tree)).toEqual([]);
  }
  await tree.locator("#tree-clear").click();
  await pauseDisclosure(branch);
  await tree.locator("[data-tree-tag]:visible").first().click();
  expect(await unsettledBranches(tree)).toEqual([]);
  await tree.locator("#tree-clear").click();
  await pauseDisclosure(branch);
  await tree.locator("#tree-collapse-all").click();
  expect(await unsettledBranches(tree)).toEqual([]);
  await expect(tree.locator('[data-open="true"]')).toHaveCount(0);

  const other = await context.newPage();
  await other.goto("/");
  await pauseDisclosure(branch);
  await other.evaluate(() => localStorage.removeItem("sz:tree-folders:v1"));
  await expect(tree.locator('[data-open="false"]')).toHaveCount(0);
  expect(await unsettledBranches(tree)).toEqual([]);
  await other.close();

  await pauseDisclosure(branch);
  await branch.evaluate((folder) => {
    document.addEventListener("astro:before-swap", () => {
      folder.setAttribute("data-swap", "seen");
    }, { once: true });
    folder.querySelector<HTMLAnchorElement>(".branch-link")!.click();
  });
  await expect(page).toHaveURL(machineLearning);
  await expect(branch).toHaveAttribute("data-swap", "seen");
  expect(await unsettledBranches(tree)).toEqual([]);
});

test("switching to reduced motion during reveal still scrolls to the current post", async ({
  page,
}) => {
  await page.setViewportSize({ ...page.viewportSize()!, height: 400 });
  await page.goto(gradient);
  await openTree(page);
  const tree = page.locator("#knowledge-sidebar");
  await tree.evaluate((rail) => {
    rail.querySelector<HTMLButtonElement>("#tree-collapse-all")!.click();
    rail.scrollTop = 0;
    rail.querySelector<HTMLButtonElement>("#tree-reveal")!.click();
    for (const node of rail.querySelectorAll(".branches"))
      for (const animation of node.getAnimations()) animation.pause();
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => unsettledBranches(tree)).toEqual([]);
  await expect(tree.locator('[data-group="categories"] a[data-post][aria-current="page"]'))
    .toBeInViewport({ ratio: 1 });
});

test("nested tree toggles settle relatives and reduced motion disables all disclosures", async ({
  page,
}) => {
  await page.goto(gradient);
  await openTree(page);
  const tree = page.locator("#knowledge-sidebar");
  const parent = treeBranch(tree, machineLearning);
  const child = treeBranch(tree, optimizationPath);
  await pauseDisclosure(child);
  await pauseDisclosure(parent);
  expect(await unsettledBranches(parent)).toHaveLength(1);
  await pauseDisclosure(parent);
  await pauseDisclosure(child);
  expect(await unsettledBranches(parent)).toHaveLength(1);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => unsettledBranches(tree)).toEqual([]);
  const calls = await tree.evaluate((rail) => {
    let calls = 0;
    for (const node of rail.querySelectorAll<HTMLElement>(".branches")) {
      const animate = node.animate.bind(node);
      node.animate = (...args) => {
        calls++;
        return animate(...args);
      };
    }
    const twisty = rail.querySelector<HTMLButtonElement>(".twisty")!;
    twisty.click();
    twisty.click();
    rail.querySelector<HTMLButtonElement>("#tree-collapse-all")!.click();
    rail.querySelector<HTMLButtonElement>("#tree-reveal")!.click();
    return calls;
  });
  expect(calls).toBe(0);
  expect(await unsettledBranches(tree)).toEqual([]);
  await expect(parent).toHaveAttribute("data-open", "true");
  await expect(child).toHaveAttribute("data-open", "true");
});

test("icon-only tree press keeps outer hit targets full size and quiet under reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(gradient);
  await openTree(page);
  const tree = page.locator("#knowledge-sidebar");
  await expect(tree).toHaveCSS("scrollbar-width", "thin");

  const snapshot = (selector: string, glyph?: string) =>
    page.evaluate(
      ({ selector, glyph }) => {
        const el = document.querySelector<HTMLElement>(selector)!;
        const box = el.getBoundingClientRect();
        const target = glyph
          ? el.querySelector<HTMLElement>(glyph)
          : null;
        return {
          width: box.width,
          height: box.height,
          transform: getComputedStyle(el).transform,
          glyph: target ? getComputedStyle(target).transform : null,
        };
      },
      { selector, glyph },
    );
  const press = async (selector: string) => {
    await page.locator(selector).scrollIntoViewIfNeeded();
    await page.locator(selector).hover();
    await page.mouse.down();
    return async () => {
      await page.mouse.move(2, 2);
      await page.mouse.up();
    };
  };

  const releaseToolbar = await press("#tree-collapse-all");
  await expect
    .poll(async () => (await snapshot("#tree-collapse-all", "svg")).glyph)
    .toBe("matrix(0.95, 0, 0, 0.95, 0, 0)");
  const toolbar = await snapshot("#tree-collapse-all", "svg");
  expect(toolbar.transform).toBe("none");
  expect(toolbar.width).toBeGreaterThanOrEqual(44);
  expect(toolbar.height).toBeGreaterThanOrEqual(44);
  await releaseToolbar();

  for (const selector of [
    '.branch-link[href="/topics/categories/ai-agents/"]',
    '[data-group="categories"] a[data-post="gradient-descent"]',
  ]) {
    const release = await press(selector);
    await page.waitForTimeout(50);
    const pressed = await snapshot(selector);
    expect(pressed.transform, `${selector} never scales`).toBe("none");
    await release();
  }

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect
    .poll(() =>
      page.evaluate(
        () => matchMedia("(prefers-reduced-motion: reduce)").matches,
      ),
    )
    .toBe(true);
  const releaseReduced = await press("#tree-collapse-all");
  await page.waitForTimeout(60);
  const reduced = await snapshot("#tree-collapse-all", "svg");
  expect(reduced.transform).toBe("none");
  expect(reduced.glyph).toBe("none");
  await releaseReduced();
});

test("desktop tags collapse to one row, keep selection, and relayout on resize", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("sidebar-width", "220"));
  await page.reload();
  const tree = page.locator("#knowledge-sidebar");
  const more = tree.locator(".tree-tags-more");
  const visiblePills = () => tree.locator("[data-tree-tag]:visible").count();
  const singleRow = () =>
    tree.locator("[data-tree-tag]:visible").evaluateAll((els) => {
      const tops = els.map((el) => el.getBoundingClientRect().top);
      return tops.length > 0 && Math.max(...tops) - Math.min(...tops) < 2;
    });

  await expect(tree).toHaveCSS("width", "220px");
  await expect(more).toBeVisible();
  await expect(more).toHaveAttribute("aria-expanded", "false");
  const collapsedLabel = (await more.innerText()).trim();
  expect(collapsedLabel).toMatch(/^\+\d+$/);
  await expect(more).toHaveAccessibleName(
    `Show ${collapsedLabel.slice(1)} more tags`,
  );
  expect(await visiblePills()).toBeLessThan(7);
  expect(await visiblePills()).toBeGreaterThan(0);
  expect(await singleRow()).toBe(true);

  await more.click();
  await expect(tree.locator("[data-tree-tag]:visible")).toHaveCount(7);
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await expect(more).toHaveText("Show fewer");
  await expect(more).not.toHaveAttribute("aria-label");
  await expect(more).toHaveAccessibleName("Show fewer");

  // Selecting a later-row tag keeps it visible after collapsing again.
  const last = tree.locator('[data-tree-tag="tool-use"]');
  await last.click();
  await more.click();
  await expect(last).toBeVisible();
  await expect(last).toHaveAttribute("aria-pressed", "true");
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await last.click();
  await expect(last).toHaveAttribute("aria-pressed", "false");
  expect(await visiblePills()).toBeLessThan(7);
  await expect(more).toBeVisible();

  const narrowCount = await visiblePills();
  const resizeHandle = page.locator("#sidebar-resize");
  await resizeHandle.focus();
  await resizeHandle.press("End");
  await expect(tree).toHaveCSS("width", "420px");
  await expect
    .poll(() => visiblePills(), { message: "wider rail fits more row-1 tags" })
    .toBeGreaterThan(narrowCount);
  expect(await singleRow()).toBe(true);
  await resizeHandle.press("Home");
  await expect(tree).toHaveCSS("width", "220px");
  await expect.poll(() => visiblePills()).toBe(narrowCount);

  await switchLanguage(page);
  const zhCollapsedLabel = (await more.innerText()).trim();
  expect(zhCollapsedLabel).toMatch(/^\+\d+$/);
  await expect(more).toHaveAccessibleName(
    `展开另外 ${zhCollapsedLabel.slice(1)} 个标签`,
  );
  await more.click();
  await expect(more).toHaveText("收起标签");
  await expect(more).not.toHaveAttribute("aria-label");
  await expect(more).toHaveAccessibleName("收起标签");
  await expect(tree.locator("[data-tree-tag]:visible")).toHaveCount(7);
  await switchLanguage(page);
  await expect(more).toHaveText("Show fewer");

  // The same collapse control works in the mobile drawer with touch targets.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#sidebar-toggle").click();
  await expect(more).toBeVisible();
  expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("collapsed tags keep +N more on row 1 and the narrow tree title stays whole", async ({
  page,
}) => {
  const expectMoreOnFirstRow = async () => {
    const tree = page.locator("#knowledge-sidebar");
    const more = tree.locator(".tree-tags-more");
    await expect(more).toBeVisible();
    const metrics = await tree.evaluate((rail) => {
      const pills = Array.from(
        rail.querySelectorAll<HTMLElement>("[data-tree-tag]"),
      ).filter((pill) => pill.getClientRects().length > 0);
      const toggle = rail.querySelector<HTMLElement>(".tree-tags-more")!;
      const first = pills[0];
      const threshold =
        first.getBoundingClientRect().top + first.offsetHeight / 2;
      return {
        pills: pills.length,
        sameRow: toggle.getBoundingClientRect().top <= threshold,
        more: toggle.textContent?.trim() ?? "",
        ariaLabel: toggle.getAttribute("aria-label"),
        overflow: rail.scrollWidth > rail.clientWidth,
      };
    });
    expect(metrics.pills).toBeGreaterThan(0);
    expect(metrics.sameRow, "+N more sits on the first tag row").toBe(true);
    expect(metrics.more).toMatch(/^\+\d+$/);
    expect(metrics.ariaLabel).toBe(
      `Show ${metrics.more.slice(1)} more tags`,
    );
    expect(metrics.overflow).toBe(false);
  };

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("sidebar-width", "268"));
  await page.reload();
  await expect(page.locator("#knowledge-sidebar")).toHaveCSS("width", "268px");
  await expectMoreOnFirstRow();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await openTree(page);
  await expectMoreOnFirstRow();

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => localStorage.setItem("sidebar-width", "220"));
  await page.goto("/");
  const tree = page.locator("#knowledge-sidebar");
  await expect(tree).toHaveCSS("width", "220px");
  const title = tree.locator("#tree-title");
  await expect(title).toHaveCSS("overflow-wrap", "normal");
  await expect(title).toHaveCSS("word-break", "normal");
  await expect(title).toHaveCSS("font-size", "13px");
  expect(
    await title.evaluate((el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const text = walker.nextNode() as Text;
      const word = text.data.slice(0, "Knowledge".length);
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, word.length);
      return {
        word,
        lines: new Set(
          Array.from(range.getClientRects()).map((rect) =>
            Math.round(rect.top),
          ),
        ).size,
        fits: el.scrollWidth <= el.clientWidth,
      };
    }),
  ).toEqual({ word: "Knowledge", lines: 1, fits: true });
  expect(
    await tree.evaluate((rail) => rail.scrollWidth <= rail.clientWidth),
  ).toBe(true);
  expect(
    await page
      .locator(".tree-head")
      .evaluate((head) => head.scrollWidth <= head.clientWidth),
  ).toBe(true);
});

test("locale changes relayout tags and keep the toggle on row 1 across rail widths", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const tree = page.locator("#knowledge-sidebar");
  const more = tree.locator(".tree-tags-more");
  const rowOneMetrics = () =>
    tree.evaluate((rail) => {
      const pills = Array.from(
        rail.querySelectorAll<HTMLElement>("[data-tree-tag]"),
      ).filter((pill) => pill.getClientRects().length > 0);
      const toggle = rail.querySelector<HTMLElement>(".tree-tags-more")!;
      const first = pills[0];
      const threshold =
        first.getBoundingClientRect().top + first.offsetHeight / 2;
      return {
        visible: pills.length,
        pressed: pills.filter(
          (pill) => pill.getAttribute("aria-pressed") === "true",
        ).length,
        sameRow: toggle.getBoundingClientRect().top <= threshold,
        more: toggle.textContent?.trim() ?? "",
        ariaLabel: toggle.getAttribute("aria-label"),
        overflow: rail.scrollWidth > rail.clientWidth,
      };
    });
  const expectRowOne = async (label: string, locale: "en" | "zh-CN") => {
    await expect(more).toBeVisible();
    const metrics = await rowOneMetrics();
    expect(metrics.visible, `${label} visible tags`).toBeGreaterThan(0);
    expect(metrics.sameRow, `${label} toggle sits on row 1`).toBe(true);
    expect(metrics.more, `${label} compact label`).toMatch(/^\+\d+$/);
    if (locale === "en")
      expect(metrics.ariaLabel, `${label} accessible name`).toBe(
        `Show ${metrics.more.slice(1)} more tags`,
      );
    else
      expect(metrics.ariaLabel, `${label} accessible name`).toBe(
        `展开另外 ${metrics.more.slice(1)} 个标签`,
      );
    expect(metrics.overflow, `${label} rail overflow`).toBe(false);
    return metrics;
  };
  const spyTagRects = () =>
    page.evaluate(() => {
      const w = window as any;
      w.__tagRects = 0;
      const original = Element.prototype.getBoundingClientRect;
      w.__restoreRects = () => {
        Element.prototype.getBoundingClientRect = original;
      };
      Element.prototype.getBoundingClientRect = function (this: Element) {
        if (this.matches?.(".tree-tags-more, [data-tree-tag]")) w.__tagRects++;
        return original.call(this);
      };
    });
  const restoreRects = () =>
    page.evaluate(() => (window as any).__restoreRects());
  const tagRects = () =>
    page.evaluate(() => (window as any).__tagRects as number);

  for (const width of [220, 268]) {
    await page.evaluate(
      (w) => {
        localStorage.setItem("sidebar-width", String(w));
        localStorage.setItem("locale", "en");
      },
      width,
    );
    await page.reload();
    await expect(tree).toHaveCSS("width", `${width}px`);
    await expectRowOne(`${width}px en`, "en");

    // Select two tags while expanded, then collapse the row again.
    await more.click();
    await tree.locator('[data-tree-tag="llms"]').click();
    await tree.locator('[data-tree-tag="inference"]').click();
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "false");
    const selected = await expectRowOne(`${width}px selected en`, "en");
    expect(selected.pressed).toBe(2);

    await spyTagRects();
    await switchLanguage(page);
    await restoreRects();
    expect(
      await tagRects(),
      `${width}px localechange remeasured the tag row`,
    ).toBeGreaterThan(0);
    const zh = await expectRowOne(`${width}px selected zh`, "zh-CN");
    expect(zh.pressed).toBe(2);
    await expect(more).toHaveAccessibleName(/^展开另外 \d+ 个标签$/);

    await spyTagRects();
    await switchLanguage(page);
    await restoreRects();
    expect(
      await tagRects(),
      `${width}px localechange back remeasured the tag row`,
    ).toBeGreaterThan(0);
    const enAgain = await expectRowOne(`${width}px selected en again`, "en");
    expect(enAgain.pressed).toBe(2);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => localStorage.setItem("locale", "en"));
  await page.goto("/");
  await openTree(page);
  await expectRowOne("390px en", "en");
  await more.click();
  await tree.locator('[data-tree-tag="llms"]').click();
  await tree.locator('[data-tree-tag="inference"]').click();
  await more.click();
  const mobileEn = await expectRowOne("390px selected en", "en");
  expect(mobileEn.pressed).toBe(2);

  await closeTree(page);
  await expect(page.locator("#tree-drawer")).toBeHidden();
  await switchLanguage(page);
  await openTree(page);
  const mobileZh = await expectRowOne("390px selected zh", "zh-CN");
  expect(mobileZh.pressed).toBe(2);
  await expect(more).toHaveAccessibleName(/^展开另外 \d+ 个标签$/);

  await closeTree(page);
  await switchLanguage(page);
  await openTree(page);
  await expectRowOne("390px selected en again", "en");
  const box = (await more.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
});

test("inline tree Clear stays inside the filter field without shifting the tags or tree", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("sidebar-width", "268"));
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  const tree = page.locator("#knowledge-sidebar");
  const input = tree.getByRole("searchbox");
  const clear = tree.locator("#tree-clear");
  const field = tree.locator(".tree-filter-field");

  await expect(clear).toBeHidden();
  await expect(tree.locator(".tree-filter-actions")).toHaveCount(0);
  await expect(tree.locator(".sort-line #tree-clear")).toHaveCount(0);
  await expect(field.locator("#tree-clear")).toHaveCount(1);

  const layout = () =>
    tree.evaluate((rail) => {
      const railTop = rail.getBoundingClientRect().top;
      const matchesEl = rail.querySelector<HTMLElement>(".tree-matches")!;
      const matchesCss = getComputedStyle(matchesEl);
      const matchShift = matchesEl.hidden
        ? 0
        : matchesEl.getBoundingClientRect().height +
          parseFloat(matchesCss.marginTop) +
          parseFloat(matchesCss.marginBottom);
      const categories =
        rail
          .querySelector<HTMLElement>('[data-group="categories"]')!
          .getBoundingClientRect().top - railTop;
      return {
        tags:
          rail
            .querySelector<HTMLElement>(".tree-tags")!
            .getBoundingClientRect().top - railTop,
        categories,
        categoriesWithoutMatches: categories - matchShift,
      };
    });
  const clearGeometry = () =>
    tree.evaluate((rail) => {
      const inputEl = rail.querySelector<HTMLInputElement>("#tree-filter")!;
      const clearEl = rail.querySelector<HTMLButtonElement>("#tree-clear")!;
      const fieldEl = rail.querySelector<HTMLElement>(".tree-filter-field")!;
      const inputBox = inputEl.getBoundingClientRect();
      const clearBox = clearEl.getBoundingClientRect();
      const fieldBox = fieldEl.getBoundingClientRect();
      const inputCss = getComputedStyle(inputEl);
      return {
        position: getComputedStyle(clearEl).position,
        inputTop: inputBox.top,
        inputBottom: inputBox.bottom,
        inputRight: inputBox.right,
        fieldTop: fieldBox.top,
        fieldBottom: fieldBox.bottom,
        clearTop: clearBox.top,
        clearBottom: clearBox.bottom,
        clearLeft: clearBox.left,
        clearRight: clearBox.right,
        contentRight:
          inputBox.right -
          parseFloat(inputCss.borderRightWidth || "0") -
          parseFloat(inputCss.paddingRight),
        scrolls:
          inputEl.scrollWidth > inputEl.clientWidth,
      };
    });
  const baseline = await layout();
  const expectStableLayout = async (
    label: string,
    checkCategories = true,
  ) => {
    const state = await layout();
    expect(state.tags, `${label} tag row`).toBeCloseTo(baseline.tags, 5);
    if (checkCategories)
      expect(
        state.categoriesWithoutMatches,
        `${label} categories without the match list`,
      ).toBeCloseTo(baseline.categories, 1);
  };

  // Typing reveals the inline clear without adding any vertical shift.
  await input.fill("optimization");
  await expect(clear).toBeVisible();
  await expectStableLayout("typed query");
  const geometry = await clearGeometry();
  expect(geometry.position).toBe("absolute");
  expect(geometry.clearTop).toBeGreaterThanOrEqual(geometry.inputTop - 0.5);
  expect(geometry.clearBottom).toBeLessThanOrEqual(geometry.inputBottom + 0.5);
  expect(geometry.clearTop).toBeGreaterThanOrEqual(geometry.fieldTop - 0.5);
  expect(geometry.clearBottom).toBeLessThanOrEqual(geometry.fieldBottom + 0.5);
  expect(geometry.clearLeft).toBeGreaterThanOrEqual(
    geometry.contentRight - 0.5,
  );
  expect(geometry.clearRight).toBeLessThanOrEqual(geometry.inputRight + 0.5);

  // Long queries scroll under the reserved padding and never hit Clear.
  await input.fill("optimization machine learning reliability tool use");
  await expect(clear).toBeVisible();
  const longGeometry = await clearGeometry();
  expect(longGeometry.scrolls).toBe(true);
  expect(longGeometry.clearLeft).toBeGreaterThanOrEqual(
    longGeometry.contentRight - 0.5,
  );
  // With no matches the categories group is hidden, so only the tag row applies.
  await expectStableLayout("long query", false);

  // Clear resets both the query and selected tags in one action.
  await input.fill("python");
  const pythonMatch = tree.locator(
    '.tree-matches button[data-match-tag="python"]',
  );
  await expect(pythonMatch).toBeVisible();
  await pythonMatch.click();
  const pythonTag = tree.locator('[data-tree-tag="python"]');
  await expect(pythonTag).toHaveAttribute("aria-pressed", "true");
  await expect(pythonTag).toBeVisible();
  await expect(clear).toBeVisible();
  await expectStableLayout("query plus selected tag");
  await clear.click();
  await expect(input).toHaveValue("");
  await expect(pythonTag).toHaveAttribute("aria-pressed", "false");
  await expect(clear).toBeHidden();
  await expect(tree.locator(".tree-matches")).toBeHidden();
  await expectStableLayout("cleared query and tag");

  // Toggling a tag alone also reveals Clear with zero vertical shift.
  const inference = tree.locator('[data-tree-tag="inference"]');
  await inference.click();
  await expect(inference).toHaveAttribute("aria-pressed", "true");
  await expect(clear).toBeVisible();
  await expectStableLayout("selected tag only");
  await clear.click();
  await expect(inference).toHaveAttribute("aria-pressed", "false");
  await expect(clear).toBeHidden();
  await expectStableLayout("cleared tag only");
});

test("tags toggle is a quiet solid hairline pill and the sort reads as secondary", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const tree = page.locator("#knowledge-sidebar");
  const more = tree.locator(".tree-tags-more");
  const sort = tree.locator("#tree-sort");
  const hairline = await tokenColor(page, "border-hairline");
  const subtle = await tokenColor(page, "border-subtle");
  const muted = await tokenColor(page, "muted");
  const accent = await tokenColor(page, "accent");
  const navHover = await tokenColor(page, "nav-hover");
  const ink = await tokenColor(page, "ink");
  const transparent = "rgba(0, 0, 0, 0)";

  await expect(more).toBeVisible();
  await expect(more).toHaveCSS("border-top-style", "solid");
  await expect(more).toHaveCSS("border-top-width", "1px");
  await expect(more).toHaveCSS("border-top-color", hairline);
  await expect(more).toHaveCSS("background-color", transparent);
  await expect(more).toHaveCSS("color", muted);
  await expect(more).toHaveCSS("font-weight", "500");

  await more.hover();
  await expect(more).toHaveCSS("background-color", navHover);
  await expect(more).toHaveCSS("border-top-color", subtle);
  await expect(more).toHaveCSS("color", accent);

  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await expect(more).toHaveCSS("color", accent);
  await expect(more).toHaveCSS("border-top-color", subtle);
  await expect(more).toHaveAccessibleName("Show fewer");
  await expect(more).not.toHaveAttribute("aria-label");
  await page.mouse.move(0, 0);
  await expect(more).toHaveCSS("color", accent);
  await expect(more).toHaveCSS("border-top-color", subtle);

  await expect(sort).toHaveCSS("height", "32px");
  await expect(sort).toHaveCSS("min-height", "32px");
  await expect(sort).toHaveCSS("background-color", transparent);
  await expect(sort).toHaveCSS("border-top-color", hairline);
  await expect(sort).toHaveCSS("color", muted);
  await expect(sort).toHaveCSS("font-size", "12.8px");
  await expect(sort).toHaveCSS("font-weight", "500");

  await sort.hover();
  await expect(sort).toHaveCSS("background-color", navHover);
  await expect(sort).toHaveCSS("border-top-color", subtle);
  await expect(sort).toHaveCSS("color", ink);
  await sort.click();
  const panelId = (await sort.getAttribute("aria-controls"))!;
  const panel = page.locator(
    `.select-panel[role="listbox"][id="${panelId}"]`,
  );
  await expect(panel).toBeVisible();
  await expect(sort).toHaveAttribute("aria-expanded", "true");
  await expect(sort).toHaveCSS("background-color", navHover);
  await expect(sort).toHaveCSS("border-top-color", subtle);
  await expect(sort).toHaveCSS("color", ink);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test("knowledge tree has zero horizontal overflow across widths and themes", async ({
  page,
}) => {
  await page.goto(gradient);
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await closeTree(page);
    for (const theme of ["light", "dark"] as const) {
      await chooseTheme(page, theme);
      for (const railWidth of [220, 268, 420]) {
        await page.evaluate(
          (w) =>
            document.documentElement.style.setProperty("--sidebar-width", `${w}px`),
          railWidth,
        );
        const tree = page.locator("#knowledge-sidebar");
        await expect(tree).toHaveCSS("width", `${railWidth}px`);
        const metrics = await tree.evaluate((rail) => {
          const right = rail.getBoundingClientRect().right;
          const protruding = Array.from(
            rail.querySelectorAll<HTMLElement>(
              ".branch-row, .branch-link, [data-post]",
            ),
          ).filter(
            (el) =>
              el.getClientRects().length > 0 &&
              el.getBoundingClientRect().right > right + 1,
          ).length;
          return {
            overflow: rail.scrollWidth > rail.clientWidth,
            protruding,
          };
        });
        expect(metrics.overflow, `${width}/${theme}/${railWidth}px rail`).toBe(
          false,
        );
        expect(metrics.protruding).toBe(0);
        await fits(page);
      }
    }
  }

  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const theme of ["light", "dark"] as const) {
      await closeTree(page);
      await chooseTheme(page, theme);
      await openTree(page);
      const tree = page.locator("#knowledge-sidebar");
      expect(
        await tree.evaluate((rail) => rail.scrollWidth <= rail.clientWidth),
        `${width}/${theme} drawer`,
      ).toBe(true);
      await fits(page);
    }
  }
});

test("facets use tab-like categories, light tag chips, counts and AND hint", async ({
  page,
}) => {
  await page.goto("/articles/");
  const tree = page.locator("#knowledge-sidebar");
  await openTree(page);
  const leaf = tree.locator('a[data-post="gradient-descent"]').first();
  await expect(leaf).toHaveAttribute(
    "title",
    "Gradient Descent, Learning Rates, and Momentum",
  );
  const clamp = await leaf.locator(":scope > span").evaluate((el) => {
    const css = getComputedStyle(el);
    return {
      clamp: css.getPropertyValue("-webkit-line-clamp"),
      overflow: css.overflow,
    };
  });
  expect(clamp).toEqual({ clamp: "2", overflow: "hidden" });
  await closeTree(page);

  const bar = page.locator("#article-filters");
  await openFacets(page);
  const accent = await tokenColor(page, "accent");
  const muted = await tokenColor(page, "muted");
  const selectedBg = await tokenColor(page, "surface-selected");
  const subtle = await tokenColor(page, "surface-subtle");
  expect(await bar.locator('[role="tablist"], [role="tab"]').count()).toBe(0);

  const category = bar.locator('[data-category="machine-learning"]');
  await expect(category).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(category).toHaveCSS("border-bottom-width", "2px");
  await category.click();
  await expect(category).toHaveAttribute("aria-pressed", "true");
  await expect(category).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(category).toHaveCSS("border-bottom-color", accent);
  await expect(category).toHaveCSS("color", accent);
  await expect(category).toHaveCSS("font-weight", "550");

  const optimization = bar.locator('[data-tag="optimization"]');
  await expect(optimization.locator(".total")).toHaveText("2");
  await expect(bar.locator('[data-tag="python"] .total')).toHaveText("1");
  await expect(optimization).toHaveCSS("background-color", subtle);
  await expect(optimization).toHaveCSS("color", muted);
  await expect(optimization).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await optimization.click();
  await expect(optimization).toHaveCSS("background-color", selectedBg);
  await expect(optimization).toHaveCSS("color", accent);
  await expect(optimization).toHaveCSS("box-shadow", "none");
  expect(
    await optimization.evaluate((el) => getComputedStyle(el).borderTopColor),
  ).not.toBe("rgba(0, 0, 0, 0)");

  const hint = bar.locator(".facet-hint");
  await expect(hint).toHaveText("Matches all selected tags");
  await switchLanguage(page);
  await expect(hint).toHaveText("匹配所有已选标签");
  await expect(bar.locator('[data-tag="optimization"] .total')).toHaveText("2");
  await expect(bar.locator(".clear-filters")).toBeEnabled();
});

test("disabled Clear is muted and keeps its reserved slot", async ({ page }) => {
  await page.goto("/articles/");
  const bar = page.locator("#article-filters");
  const clear = bar.locator(".clear-filters");
  const accent = await tokenColor(page, "accent");
  const muted = await tokenColor(page, "muted");
  await expect(clear).toBeDisabled();
  await expect(clear).toBeVisible();
  await expect(clear).toHaveCSS("color", muted);
  await expect(clear).toHaveCSS("opacity", "0.55");
  const before = (await clear.boundingBox())!;
  expect(before.width).toBeGreaterThan(0);
  expect(before.height).toBeGreaterThanOrEqual(44);

  await bar.getByRole("searchbox").fill("momentum");
  await expect(clear).toBeEnabled();
  await expect(clear).toHaveCSS("color", accent);
  await expect(clear).toHaveCSS("opacity", "1");
  const after = (await clear.boundingBox())!;
  expect(after.width).toBe(before.width);
  expect(after.x).toBe(before.x);
  await fits(page);
});

test("knowledge rail fits 220px and 420px with localized tree controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("sidebar-width", "220"));
  await page.reload();
  const tree = page.locator("#knowledge-sidebar");
  const collapseAll = tree.locator("#tree-collapse-all");
  const reveal = tree.locator("#tree-reveal");
  await expect(tree).toHaveCSS("width", "220px");
  await expect(collapseAll).toHaveAccessibleName("Collapse all folders");
  await expect(collapseAll).toHaveAttribute("title", "Collapse all folders");
  await expect(reveal).toHaveAccessibleName("Reveal current article");
  await expect(reveal).toHaveAttribute("title", "Reveal current article");

  for (const width of [220, 420]) {
    if (width === 420) {
      await page.evaluate(() => localStorage.setItem("sidebar-width", "420"));
      await page.reload();
    }
    await expect(tree).toHaveCSS("width", `${width}px`);
    const toolbarSvg = tree.locator("#tree-collapse-all svg");
    await expect(toolbarSvg).toHaveCSS("width", "18px");
    await expect(toolbarSvg).toHaveCSS("height", "18px");
    expect(
      await tree.evaluate((el) => el.scrollWidth <= el.clientWidth),
      `${width}px rail`,
    ).toBe(true);
    expect(
      await page
        .locator(".tree-head")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
      `${width}px head`,
    ).toBe(true);
    const treeBox = (await tree.boundingBox())!;
    for (const button of await tree.locator(".tree-head button:visible").all()) {
      const box = (await button.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(treeBox.x + width + 1);
    }
    await fits(page);
  }

  await switchLanguage(page);
  await expect(tree.locator("#tree-collapse-all")).toHaveAccessibleName(
    "收起全部文件夹",
  );
  await expect(tree.locator("#tree-collapse-all")).toHaveAttribute(
    "title",
    "收起全部文件夹",
  );
  await expect(tree.locator("#tree-reveal")).toHaveAccessibleName("定位当前文章");
  await expect(tree.locator("#tree-reveal")).toHaveAttribute(
    "title",
    "定位当前文章",
  );
  expect(await tree.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await fits(page);
});

test("mobile tree drawer keeps focus and 44px targets", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator("#sidebar-toggle").click();
  const drawer = page.locator("#tree-drawer");
  const tree = page.locator("#knowledge-sidebar");
  await expect(drawer).toBeVisible();
  await expect(page.locator("#tree-close")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(tree.getByRole("searchbox")).toBeFocused();

  const small = await tree.evaluate((rail) => {
    const visible = (el: HTMLElement) => el.getClientRects().length > 0;
    return Array.from(rail.querySelectorAll<HTMLElement>("button, input"))
      .filter(visible)
      .map((el) => {
        const box = el.getBoundingClientRect();
        // Twisties keep a compact 32px column (>= 24x24 WCAG 2.2 AA) and 44px height.
        const minW = el.classList.contains("twisty") ? 23.5 : 43.5;
        return {
          label: el.id || el.className || el.tagName,
          width: box.width,
          height: box.height,
          minW,
        };
      })
      .filter(({ width, height, minW }) => width < minW || height < 43.5);
  });
  expect(small).toEqual([]);
  expect(await tree.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await fits(page);
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(page.locator("#sidebar-toggle")).toBeFocused();
});

test("ClientRouter Back and Forward retain unscoped filters across a category visit", async ({ page }) => {
  const filtered = "/articles/?category=machine-learning&tags=optimization";
  const topic = "/topics/categories/ai-agents/";
  const scoped = page.locator('.article-explorer[data-locked-category="ai-agents"]');
  const filters = page.locator(".article-explorer:not([data-locked-category]) .article-filters");
  async function expectFilters() {
    await expect(filters).toBeVisible();
    await expect(filters.locator('[data-category="machine-learning"]')).toHaveAttribute("aria-pressed", "true");
    await expect(filters.locator('[data-tag="optimization"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(filtered);
    expect((await articleIds(page)).sort()).toEqual(["gradient-descent", "training-dynamics"]);
  }

  await page.goto(filtered);
  await expectFilters();
  const rail = await page.locator("#knowledge-sidebar").elementHandle();
  await openTree(page);
  await page.locator(`#knowledge-sidebar .branch-link[href="${topic}"]`).click();
  await expect(scoped.locator(".article-filters")).toBeVisible();
  await expect(page).toHaveURL(topic);
  expect(await rail!.evaluate((el) => el === document.getElementById("knowledge-sidebar"))).toBe(true);
  // Only the live workspace's grid transition should finish the persisted rail's motion.
  expect(await page.evaluate(() => {
    const root = document.documentElement;
    const workspace = document.querySelector(".workspace")!;
    root.dataset.sidebarAnimating = "";
    function end(target: Element, propertyName: string) {
      target.dispatchEvent(new TransitionEvent("transitionend", { bubbles: true, propertyName }));
      return root.hasAttribute("data-sidebar-animating");
    }
    return [
      end(workspace, "opacity"),
      end(document.querySelector(".page-column")!, "grid-template-columns"),
      end(workspace, "grid-template-columns"),
    ];
  })).toEqual([true, true, false]);

  await page.goBack();
  await expectFilters();
  await page.goForward();
  await expect(scoped.locator(".article-filters")).toBeVisible();
  await expect(page).toHaveURL(topic);
  expect(await articleIds(page)).toEqual(["reliable-agents"]);
});

test("knowledge tree fades follow real overflow without covering controls or extending the rail", async ({
  page,
}) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 600 });
  await page.goto("/");
  await openTree(page);
  const rail = page.locator("#knowledge-sidebar");
  const fade = rail.locator(".tree-fade-bottom");
  await expect(rail).toHaveAttribute("data-fade-bottom", "true");
  await expect(rail).not.toHaveAttribute("data-fade-top");
  await expect(fade).toHaveCSS("opacity", "1");
  await expect(fade).toHaveCSS("pointer-events", "none");
  await expect(fade).toHaveAttribute("aria-hidden", "true");
  const dimensions = await rail.evaluate((el) => {
    const bottom = el.querySelector<HTMLElement>(".tree-fade-bottom")!;
    const rect = bottom.getBoundingClientRect();
    const bounds = el.getBoundingClientRect();
    const height = el.scrollHeight;
    bottom.style.display = "none";
    const natural = el.scrollHeight;
    bottom.style.removeProperty("display");
    return {
      extra: height - natural,
      overflow: el.scrollWidth - el.clientWidth,
      offset: Math.abs(rect.bottom - bounds.bottom),
      inside: rect.right <= bounds.left + el.clientWidth,
    };
  });
  expect(dimensions.extra).toBe(0);
  expect(dimensions.overflow).toBe(0);
  expect(dimensions.offset).toBeLessThan(1);
  expect(dimensions.inside).toBe(true);

  await rail.evaluate((el) => { el.scrollTop = 80; });
  await expect(rail).toHaveAttribute("data-fade-top", "true");
  await expect(rail).toHaveAttribute("data-fade-bottom", "true");
  const head = rail.locator(".tree-head");
  const topFade = () => head.evaluate((el) => {
    const css = getComputedStyle(el, "::after");
    return [css.opacity, css.pointerEvents];
  });
  await expect.poll(topFade).toEqual(["1", "none"]);
  await rail.locator(".twisty").first().focus();
  await page.keyboard.press("Tab");
  await expect(rail.locator(".branch-link:focus-visible")).toBeFocused();
  await expect(rail).toHaveAttribute("data-fade-top", "true");
  await expect(rail).toHaveAttribute("data-fade-bottom", "true");
  expect(await topFade()).toEqual(["0", "none"]);
  await expect(fade).toHaveCSS("opacity", "0");
  await head.locator("#tree-collapse-all").evaluate((button) => button.focus({ preventScroll: true }));
  await expect.poll(topFade).toEqual(["1", "none"]);
  await expect(fade).toHaveCSS("opacity", "1");
  await rail.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect(rail).not.toHaveAttribute("data-fade-bottom");
  await expect(rail).toHaveAttribute("data-fade-top", "true");
  await expect(fade).toHaveCSS("opacity", "0");

  await page.locator("#tree-collapse-all").click();
  await expect(rail).not.toHaveAttribute("data-fade-top");
  await expect(rail).not.toHaveAttribute("data-fade-bottom");
  expect(await rail.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
  await expect.poll(topFade).toEqual(["0", "none"]);
  // Size the rail just above the actual collapsed content in either layout.
  const height = await rail.evaluate((el) => {
    const last = el.querySelector("section:last-of-type")!;
    return Math.ceil(last.getBoundingClientRect().bottom + parseFloat(getComputedStyle(el).paddingBottom)) + 4;
  });
  await page.setViewportSize({ width: page.viewportSize()!.width, height });
  await rail.locator(".twisty:visible").first().click();
  await expect(rail).toHaveAttribute("data-fade-bottom", "true");
  await page.emulateMedia({ media: "print" });
  await expect(fade).toHaveCSS("display", "none");
  expect(await head.evaluate((el) => getComputedStyle(el, "::after").display)).toBe("none");
});
