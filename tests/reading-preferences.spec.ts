import { expect, test, type Page } from "@playwright/test";
import { validPostId, validSeriesId } from "../src/lib/storage";

const article = "/articles/gradient-descent/";
const shortcut = "Alt+Shift+KeyF";
const defaults = {
  version: 1,
  fontScale: 1,
  leading: 1.8,
  layouts: {
    home: { width: "medium", measure: 1240 },
    articles: { width: "medium", measure: 980 },
    topics: { width: "medium", measure: 1040 },
    series: { width: "medium", measure: 1040 },
    archive: { width: "medium", measure: 880 },
    about: { width: "medium", measure: 780 },
    reader: { width: "medium", measure: 740 },
  },
};
const savedSidebar = (page: Page) =>
  page.evaluate(() => localStorage.getItem("sidebar-collapsed"));

test("storage validators accept nested post IDs and kebab-case series only", () => {
  expect(validPostId("notes/part-2")).toBe(true);
  expect(validSeriesId("notes/part-2")).toBe(false);
  expect(validSeriesId("part-2")).toBe(true);
  for (const value of [null, 1, "__proto__", "/a", "a//b", "a--b", "a".repeat(161)]) {
    expect(validPostId(value)).toBe(false);
    expect(validSeriesId(value)).toBe(false);
  }
});

test("custom measure takes precedence and reset retains only the four original fields", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("sz:user-prefs:v1", JSON.stringify({ version: 1, fontScale: 1, leading: 1.8, layouts: { reader: { width: "custom", measure: 980 } } }));
  });
  await page.goto(article);
  await expect(page.locator("html")).toHaveAttribute("data-width", "custom");
  await page.click("#reading-toggle");
  await expect(page.locator(".measure-value")).toHaveText("980px");
  await expect(page.locator("#readerMeasure")).toHaveValue("980");
  await expect(page.locator('[data-mode-width][aria-pressed="true"]')).toHaveCount(0);
  await page.click("#reading-focus");
  await page.click("#reading-reset");
  await expect(page.locator("#reading-focus")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveAttribute("data-focus", "true");
  expect(await page.evaluate(() => localStorage.getItem("sz:user-prefs:v1"))).toBe(JSON.stringify(defaults));
  expect(await page.evaluate(() => localStorage.getItem("sz:focus:v1"))).toBe("true");
});

test.describe("CSS defaults", () => {
  test.use({ javaScriptEnabled: false });
  test("the reader measure determines both layout limits without JavaScript", async ({ page }) => {
    await page.goto(article);
    const widths = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.style.position = "absolute";
      document.body.append(probe);
      return ["--reader-measure", "--wrap-max", "--narrow-max"].map((token) => {
        probe.style.width = `var(${token})`;
        return probe.getBoundingClientRect().width;
      });
    });
    expect(widths).toEqual([740, 1100, 780]);
  });
});

test("Full shrinks from the visible edge on the first key or drag and survives outward motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(article);
  await page.click("#reading-toggle");
  await page.click('[data-mode-width="full"]');
  await page.keyboard.press("Escape");
  const edge = page.locator('[data-reader-edge="right"]');
  const width = () => page.locator(".reader article").evaluate((el) => el.getBoundingClientRect().width);
  const settle = () => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("sz:user-prefs:v1")!).layouts.reader);
  const full = { width: "full" };
  for (const viewport of [1280, 1440]) {
    await page.setViewportSize({ width: viewport, height: 900 });
    await expect(page.locator("html")).toHaveAttribute("data-sidebar", "open");
    await settle();
    const start = await width();
    expect(start).toBeLessThanOrEqual(1080);
    const expected = Math.round((Math.floor(start) - 20) / 20) * 20;
    await edge.press("ArrowLeft");
    await expect.poll(width).toBe(expected);
    expect(await saved()).toMatchObject({ measure: expected });

    await page.click("#reading-toggle");
    await page.click('[data-mode-width="full"]');
    await page.keyboard.press("Escape");
    await settle();
    await expect.poll(width).toBe(start);
    const box = (await edge.boundingBox())!;
    const x = Math.round(box.x + box.width / 2);
    const y = Math.max(160, Math.ceil(box.y) + 12);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 20, y);
    await page.mouse.up();
    expect(await saved()).toMatchObject(full);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 10, y);
    await expect.poll(width).toBe(expected);
    await page.mouse.move(x, y);
    await page.mouse.up();
    expect(await saved()).toMatchObject(full);
    await expect.poll(width).toBe(start);
    await page.mouse.down();
    await page.mouse.move(x - 10, y);
    await expect.poll(width).toBe(expected);
    await page.mouse.up();
    expect(await saved()).toMatchObject({ measure: expected });
    await expect.poll(width).toBeLessThan(start);
    await page.click("#reading-toggle");
    await page.click('[data-mode-width="full"]');
    await page.keyboard.press("Escape");
  }
  await page.click("#sidebar-toggle");
  await expect.poll(width).toBeGreaterThan(0);
  expect(await saved()).toMatchObject(full);
  await page.keyboard.press(shortcut);
  await page.setViewportSize({ width: 1093, height: 900 });
  await expect(edge).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(1093);
});

for (const collapsed of [false, true]) {
  test(`Focus Mode restores a normally ${collapsed ? "collapsed" : "open"} sidebar`, async ({ page }) => {
    const desktop = page.viewportSize()!.width >= 1280;
    await page.addInitScript((collapsed) => {
      localStorage.setItem("sidebar-collapsed", String(collapsed));
      const firstFrame = () => {
        if (!document.querySelector(".reader")) return void requestAnimationFrame(firstFrame);
        const root = document.documentElement;
        root.dataset.firstFocus = [root.dataset.focus, root.dataset.sidebar].join("/");
      };
      requestAnimationFrame(firstFrame);
    }, collapsed);
    await page.goto(article);
    const root = page.locator("html");
    const button = page.locator("#reading-focus");
    const tree = page.locator("#sidebar-toggle");
    const rail = page.locator("#knowledge-sidebar");
    await page.keyboard.press(shortcut);
    await expect(button).toHaveAttribute("aria-pressed", "true");
    expect(await savedSidebar(page)).toBe(String(collapsed));
    await page.reload();
    await expect(root).toHaveAttribute("data-first-focus", "true/collapsed");
    await expect(page.locator(".mast")).toBeVisible();
    await expect(page.locator(".mast")).toHaveCSS("height", desktop ? "76px" : "65px");
    await expect(rail).toHaveJSProperty("inert", true);
    await expect(page.locator(".sidebar-shell")).toHaveJSProperty("inert", true);
    await expect(tree).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("aside.toc")).toBeHidden();
    if (!desktop) await expect(page.locator("details.toc")).toBeVisible();
    await expect(page.locator(".reader")).toHaveCSS("grid-template-columns", /^[\d.]+px$/);

    await page.evaluate(() => {
      document.addEventListener("astro:after-swap", () => {
        const root = document.documentElement;
        root.dataset.swappedFocus = root.dataset.focus ?? "off";
      }, { once: true });
    });
    await page.click(".mast .brand");
    await expect(page).toHaveURL("/");
    await expect(root).toHaveAttribute("data-swapped-focus", "true");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press(shortcut);
    await expect(root).not.toHaveAttribute("data-focus");
    await expect(root).toHaveAttribute("data-sidebar", collapsed ? "collapsed" : "open");
    await expect(rail).toHaveJSProperty("inert", collapsed || !desktop);
    await expect(tree).toHaveAttribute("aria-expanded", String(desktop && !collapsed));
    expect(await savedSidebar(page)).toBe(String(collapsed));

    await page.click("#reading-toggle");
    await button.click();
    await tree.click();
    await expect(root).not.toHaveAttribute("data-focus");
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(tree).toHaveAttribute("aria-expanded", "true");
    await expect(rail).toHaveJSProperty("inert", false);
    await expect(rail).toBeVisible();
    expect(await savedSidebar(page)).toBe(String(collapsed));
    if (desktop) {
      await tree.click();
      expect(await savedSidebar(page)).toBe("true");
      await tree.click();
      expect(await savedSidebar(page)).toBe("false");
    } else {
      await expect(page.locator("#tree-drawer")).toBeVisible();
      await expect(page.locator("#tree-close")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(rail).toHaveJSProperty("inert", true);
    }
  });
}

test("Focus Mode synchronizes tabs and closes an open drawer", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(article);
  const other = await context.newPage();
  await other.goto("/");
  await page.click("#sidebar-toggle");
  await expect(page.locator("#tree-drawer")).toBeVisible();
  await other.keyboard.press(shortcut);
  await expect(page.locator("html")).toHaveAttribute("data-focus", "true");
  await expect(page.locator("#tree-drawer")).toBeHidden();
  await expect(page.locator(".sidebar-shell #knowledge-sidebar")).toHaveJSProperty("inert", true);
  await expect(page.locator("#sidebar-toggle")).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press(shortcut);
  await expect(other.locator("#reading-focus")).toHaveAttribute("aria-pressed", "false");
  await other.close();
});

test("the shortcut respects editing, composition, modifiers, repetition and dialogs", async ({ page }) => {
  await page.goto(article);
  const toggles = await page.evaluate(() => {
    let changes = 0;
    window.addEventListener("focusmodechange", () => changes++);
    const press = (target: Element, options: KeyboardEventInit = {}) =>
      target.dispatchEvent(new KeyboardEvent("keydown", {
        code: "KeyF", altKey: true, shiftKey: true, bubbles: true, ...options,
      }));
    for (const tag of ["input", "textarea", "select", "div"]) {
      const field = document.createElement(tag);
      if (tag === "div") field.contentEditable = "true";
      document.body.append(field);
      press(field);
      field.remove();
    }
    press(document.body, { isComposing: true });
    press(document.body, { repeat: true });
    press(document.body, { ctrlKey: true });
    press(document.body, { metaKey: true });
    const dialog = document.createElement("dialog");
    document.body.append(dialog);
    dialog.show();
    press(document.body);
    dialog.remove();
    return changes;
  });
  expect(toggles).toBe(0);
  await page.keyboard.press(shortcut);
  await expect(page.locator("html")).toHaveAttribute("data-focus", "true");
});

test("invalid storage is ignored and unavailable storage keeps the tab interactive", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(article);
  for (const raw of ["{", '"true"', "1", " ".repeat(65_533) + "true"]) {
    await page.evaluate((value) => {
      localStorage.setItem("sz:focus:v1", value);
      localStorage.setItem("sz:user-prefs:v1", "{");
    }, raw);
    await page.reload();
    await expect(page.locator("html")).not.toHaveAttribute("data-focus");
    await expect(page.locator("#readerMeasure")).toHaveValue("740");
  }
  await page.addInitScript(() => {
    if (location.search === "?blocked") {
      Object.defineProperty(window, "localStorage", {
        get() { throw new DOMException("Blocked", "SecurityError"); },
      });
    } else if (location.search === "?read") {
      Storage.prototype.getItem = () => { throw new DOMException("Blocked", "SecurityError"); };
    } else {
      localStorage.setItem("sz:focus:v1", "false");
      Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
    }
  });
  for (const mode of ["quota", "blocked", "read"]) {
    await page.goto(article + "?" + mode);
    await page.keyboard.press(shortcut);
    await expect(page.locator("html")).toHaveAttribute("data-focus", "true");
    await page.click("#reading-toggle");
    await page.locator("#readerMeasure").press("End");
    await expect(page.locator(".measure-value")).toHaveText("1080px");
    await page.click("#reading-focus");
    await expect(page.locator("html")).not.toHaveAttribute("data-focus");
  }
  expect(errors).toEqual([]);
});

test("range fill and preview respond to keyboard changes in both languages and themes", async ({ page }) => {
  const panel = page.locator("#reading-panel");
  const preview = panel.locator(".reading-preview p");
  const sizes = page.viewportSize()!.width >= 1280 ? [[1440, 900]] : [[320, 568], [390, 844]];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto(article);
    for (const theme of ["light", "dark"]) {
      await page.click("#theme");
      await page.click(`#theme-options [data-value="${theme}"]`);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await page.click("#reading-toggle");
      await expect(page.locator("#reading-close")).toBeFocused();
      await page.click("#reading-reset");
      const metrics = () => preview.evaluate((el) => {
        const css = getComputedStyle(el);
        return [parseFloat(css.fontSize), parseFloat(css.lineHeight) / parseFloat(css.fontSize)];
      });
      const [font, leading] = await metrics();
      for (const slider of await panel.getByRole("slider").all()) {
        await slider.press("Home");
        await expect(slider).toHaveCSS("--fill", "0%");
        await slider.press("End");
        await expect(slider).toHaveCSS("--fill", "100%");
      }
      const [larger, looser] = await metrics();
      expect(larger).toBeGreaterThan(font);
      expect(looser).toBeGreaterThan(leading);
      await expect(panel.locator("output")).toHaveText(["130%", "2.20"]);
      for (const chinese of [false, true]) {
        await expect(page.locator("#readerMeasure")).toHaveAccessibleName(chinese ? "内容宽度" : "Content width");
        await expect(page.locator("#reading-focus")).toHaveAccessibleName(chinese ? "专注模式" : "Focus Mode");
        await expect(preview).toHaveText(chinese ? /下一步/ : /small step/);
        await expect(panel).toBeInViewport({ ratio: 1 });
        expect(await panel.evaluate((el) =>
          el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight &&
          document.documentElement.scrollWidth <= document.documentElement.clientWidth &&
          [...el.querySelectorAll(".stepper button")].every((b) => b.clientWidth >= 44 && b.clientHeight >= 44),
        )).toBe(true);
        await page.click(".mast .language");
      }
      await page.keyboard.press("Escape");
      await expect(page.locator("#reading-toggle")).toBeFocused();
    }
  }
});
