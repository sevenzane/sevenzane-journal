import { inFocusMode, toggleFocusMode } from "./focus";
import { bindSidebarResize } from "./sidebar";
import { setNavOpen } from "./navmenu";
import {
  requestContentFocus,
  suppressTriggerFocus,
} from "./navfocus";
import { currentLocale, translate } from "./i18n";
import {
  filterCatalog,
  hasActiveFilters,
  sortCatalog,
  type SortKey,
  type CatalogItem,
} from "./catalog";
import { createStore } from "./storage";
import { iconPaths } from "./icons";

export function mountKnowledgeTree() {
  const root = document.documentElement;
  const rail = document.getElementById("knowledge-sidebar")!;
  if (rail.dataset.bound === "true") return;
  rail.dataset.bound = "true";
  const toggle = document.getElementById("sidebar-toggle")!;
  const drawer = document.querySelector<HTMLDialogElement>("#tree-drawer")!;
  const desktop = matchMedia("(min-width: 1280px)");
  const shell = rail.parentElement!;
  const handle = document.getElementById("sidebar-resize")!;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let fadeFrame = 0;
  function syncEdgeFade() {
    if (fadeFrame) return;
    fadeFrame = requestAnimationFrame(() => {
      fadeFrame = 0;
      const { scrollTop, clientHeight, scrollHeight } = rail;
      if (scrollTop > 2) rail.dataset.fadeTop = "true";
      else delete rail.dataset.fadeTop;
      if (scrollTop + clientHeight < scrollHeight - 2) rail.dataset.fadeBottom = "true";
      else delete rail.dataset.fadeBottom;
    });
  }
  rail.addEventListener("scroll", syncEdgeFade, { passive: true });

  let motionTimer: number;
  function endMotion() {
    clearTimeout(motionTimer);
    delete root.dataset.sidebarAnimating;
  }
  // The rail persists while ClientRouter replaces its workspace.
  document.addEventListener("transitionend", (event) => {
    if (
      event.target instanceof Element &&
      event.target.matches(".workspace") &&
      event.propertyName === "grid-template-columns"
    )
      endMotion();
  });
  reduced.addEventListener("change", () => {
    endMotion();
    settleBranches();
  });

  const reveal = rail.querySelector<HTMLButtonElement>("#tree-reveal")!;
  const locateStatus = rail.querySelector<HTMLElement>("#tree-locate-status")!;
  const locateMessage = rail.querySelector<HTMLElement>("#tree-locate-message")!;
  const locateClear = rail.querySelector<HTMLButtonElement>("#tree-locate-clear")!;
  function hideLocateStatus() {
    locateStatus.hidden = true;
    locateMessage.textContent = "";
  }
  function renderLocateMessage() {
    if (locateStatus.hidden) return;
    locateMessage.textContent = translate(currentLocale(), "treeLocateHidden");
    scrollInRail(locateStatus);
  }
  document.addEventListener("localechange", renderLocateMessage);

  const currentLinks = () =>
    Array.from(rail.querySelectorAll<HTMLAnchorElement>('a[aria-current="page"]'));

  // Automatic reveals only scroll. Opening folders and clearing filters require
  // explicit actions, even when the rail persists across a page change.
  function revealCurrent() {
    if (!rail.clientWidth) return;
    const visible = currentLinks().filter((link) => {
      if (link.hidden || link.closest("[hidden], [inert]")) return false;
      const style = getComputedStyle(link);
      return style.display !== "none" && style.visibility !== "hidden" &&
        link.getClientRects().length > 0;
    });
    const link = visible.find((item) => item.closest('[data-group="categories"]')) ?? visible[0];
    if (link) scrollInRail(link);
  }

  function scrollInRail(target: HTMLElement) {
    const bounds = target.getBoundingClientRect();
    const view = rail.getBoundingClientRect();
    const top = view.top + parseFloat(getComputedStyle(rail).scrollPaddingTop);
    const bottom = Math.min(view.bottom, window.innerHeight) - 4;
    if (bounds.top >= top && bounds.bottom <= bottom) return;
    // Keep article anchors and restored document scroll independent of the tree.
    const options = {
      block: "nearest",
      behavior: "instant",
      container: "nearest",
    } as const;
    target.scrollIntoView(options);
    const excess = target.getBoundingClientRect().bottom - bottom;
    if (excess > 0) rail.scrollTop += Math.ceil(excess);
  }

  const normalizePath = (path: string) =>
    path.endsWith("/") ? path : path + "/";
  function syncCurrent() {
    const current = normalizePath(location.pathname);
    for (const link of rail.querySelectorAll<HTMLAnchorElement>(
      "a.branch-link[href], a[data-post][href]",
    )) {
      const href = normalizePath(new URL(link.href, location.origin).pathname);
      if (href === current) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    reveal.disabled = currentLinks().length === 0;
    hideLocateStatus();
    for (const row of rail.querySelectorAll<HTMLElement>(".branch-row")) {
      const branch = row.parentElement!;
      const ownCurrent =
        row.querySelector<HTMLAnchorElement>(":scope > .branch-link")
          ?.getAttribute("aria-current") === "page";
      const holdsCurrent = !!branch.querySelector(
        ':scope > .branches a[aria-current="page"]',
      );
      if (!ownCurrent && holdsCurrent) row.dataset.ancestor = "true";
      else delete row.dataset.ancestor;
    }
  }
  document.addEventListener("astro:before-swap", () => {
    settleBranches();
    if (drawer.open) drawer.close();
    if (rail.parentElement === drawer) shell.prepend(rail);
    syncLayout();
  });
  const onPageChange = () => {
    syncCurrent();
    revealCurrent();
    syncEdgeFade();
  };
  document.addEventListener("astro:after-swap", onPageChange);
  document.addEventListener("astro:page-load", onPageChange);

  function syncLayout() {
    if (desktop.matches && drawer.open) drawer.close();
    if (!drawer.open && rail.parentElement === drawer) shell.prepend(rail);
    const expanded = desktop.matches
      ? root.dataset.sidebar === "open"
      : drawer.open;
    shell.inert = !desktop.matches || !expanded;
    rail.inert = !expanded;
    toggle.setAttribute("aria-expanded", String(expanded));
    syncEdgeFade();
  }
  function focusToggle() {
    toggle.focus({ preventScroll: true });
    if (toggle.matches(":focus-visible") && toggle.getBoundingClientRect().top < 0)
      toggle.scrollIntoView({ block: "center", behavior: "instant" });
  }
  // Pre-paint may already have hidden the dock for Focus Mode. Remember
  // the normal choice separately, including when persistence is blocked.
  let normalCollapsed = false;
  try {
    normalCollapsed = localStorage.getItem("sidebar-collapsed") === "true";
  } catch {}

  function applyDock(collapsed: boolean) {
    root.dataset.sidebar = collapsed ? "collapsed" : "open";
    syncLayout();
    if (!collapsed && desktop.matches) revealCurrent();
  }

  window.addEventListener("journal:sidebar-sync", () => {
    endMotion();
    const restoreFocus = shell.contains(document.activeElement) || drawer.open;
    if (drawer.open) drawer.close();
    applyDock(inFocusMode() || normalCollapsed);
    if (restoreFocus) focusToggle();
  });

  function dock() {
    const collapsed = root.dataset.sidebar === "open";
    if (!reduced.matches && !root.hasAttribute("data-resizing")) {
      root.dataset.sidebarAnimating = "";
      clearTimeout(motionTimer);
      motionTimer = window.setTimeout(endMotion, 300);
    }
    normalCollapsed = collapsed;
    try {
      localStorage.setItem("sidebar-collapsed", String(collapsed));
    } catch {}
    applyDock(collapsed);
    if (collapsed) focusToggle();
  }
  bindSidebarResize(handle, desktop, dock, endMotion);
  toggle.onclick = () => {
    const reveal = inFocusMode();
    if (reveal) toggleFocusMode();
    if (desktop.matches) {
      if (reveal) applyDock(false);
      else dock();
      return;
    }
    setNavOpen(false);
    drawer.append(rail);
    rail.inert = false;
    drawer.showModal();
    closeButton.focus();
    syncLayout();
    layoutTags();
    revealCurrent();
  };
  const closeButton = document.getElementById("tree-close")!;
  closeButton.onclick = () => drawer.close();
  document.getElementById("tree-collapse")!.onclick = dock;
  drawer.onclose = syncLayout;
  drawer.onclick = (event) => {
    if (event.target === drawer) drawer.close();
  };
  rail.addEventListener("click", (event) => {
    if (
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      !desktop.matches &&
      drawer.open &&
      event.target instanceof Element &&
      event.target.closest("a[href]")
    ) {
      requestContentFocus("drawer");
    }
  });
  drawer.onkeydown = (event) => {
    if (event.key === "Escape" && !event.isComposing) {
      event.preventDefault();
      drawer.close();
    }
  };
  desktop.addEventListener("change", () => {
    endMotion();
    syncLayout();
    layoutTags();
    if (desktop.matches) revealCurrent();
  });
  // Hiding the dock can clear document.activeElement before the media query fires.
  shell.addEventListener("focusout", (event) => {
    if (
      !event.relatedTarget &&
      !desktop.matches &&
      !drawer.open &&
      !suppressTriggerFocus("drawer")
    ) {
      focusToggle();
    }
  });
  syncLayout();

  const catalog: CatalogItem[] = JSON.parse(
    document.getElementById("articles-catalog")!.textContent!,
  );
  const controls = rail.querySelector<HTMLElement>(".tree-controls")!;
  const input = controls.querySelector("input")!;
  const sort = controls.querySelector<HTMLButtonElement>(".select-trigger")!;
  const clear = document.getElementById("tree-clear")!;
  const empty = document.getElementById("tree-empty")!;
  const pills = controls.querySelectorAll<HTMLButtonElement>("[data-tree-tag]");
  const tagControls = controls.querySelectorAll<HTMLButtonElement>(
    "[data-tree-tag], [data-match-tag]",
  );
  const selected = new Set<string>();
  const summary = document.getElementById("tree-summary")!;
  const matchList = controls.querySelector<HTMLElement>(".tree-matches")!;
  const directLinks = Array.from(
    matchList.querySelectorAll<HTMLElement>("[data-match-name]"),
    (link) => ({
      link,
      name: link.dataset.matchName!,
      count: link.querySelector(".match-count")!,
      ids: JSON.parse(link.dataset.matchPosts!) as string[],
    }),
  );
  let counts: { articles: number; direct: number } | undefined;
  function renderSummary() {
    summary.textContent = counts
      ? translate(currentLocale(), "treeSummary", counts.articles).replace(
          "{matches}",
          String(counts.direct),
        )
      : "";
  }
  document.addEventListener("localechange", renderSummary);

  // The drawer wraps the tag row instead of scrolling it sideways: the first
  // row stays visible with a toggle for the rest, and a selected tag never
  // hides behind the fold.
  const tagBox = controls.querySelector<HTMLElement>(".tree-tags")!;
  const tagPills = Array.from(pills);
  const moreTags = tagBox.querySelector<HTMLButtonElement>(".tree-tags-more")!;
  let tagsExpanded = false;
  function renderTagToggle(hidden: number) {
    moreTags.hidden = hidden === 0 && !tagsExpanded;
    moreTags.setAttribute("aria-expanded", String(tagsExpanded));
    if (tagsExpanded) {
      moreTags.textContent = translate(currentLocale(), "fewerTags");
      moreTags.removeAttribute("aria-label");
    } else {
      moreTags.textContent = translate(currentLocale(), "moreTags", hidden);
      moreTags.setAttribute(
        "aria-label",
        translate(currentLocale(), "moreTagsAria", hidden),
      );
    }
  }
  function layoutTags() {
    syncEdgeFade();
    for (const pill of tagPills) pill.hidden = false;
    moreTags.hidden = true;
    let hidden = 0;
    if (!tagsExpanded) {
      const first = tagPills[0]?.getBoundingClientRect().top ?? 0;
      const rowThreshold = first + (tagPills[0]?.offsetHeight ?? 0) / 2;
      // Read all positions before toggling visibility to avoid reflow loops.
      const tops = tagPills.map((pill) => pill.getBoundingClientRect().top);
      tagPills.forEach((pill, index) => {
        const pressed = pill.getAttribute("aria-pressed") === "true";
        pill.hidden = !pressed && tops[index] > rowThreshold;
      });
      hidden = tagPills.filter((pill) => pill.hidden).length;
      renderTagToggle(hidden);
      // Keep the "+N" toggle on row 1 instead of stranding it on row 2.
      const toggleThreshold = () => {
        const lead = tagPills.find((pill) => !pill.hidden);
        if (!lead) return rowThreshold;
        return lead.getBoundingClientRect().top + lead.offsetHeight / 2;
      };
      while (
        !moreTags.hidden &&
        moreTags.getBoundingClientRect().top > toggleThreshold()
      ) {
        const visible = tagPills.filter((pill) => !pill.hidden);
        const candidates = visible.filter(
          (pill) => pill.getAttribute("aria-pressed") !== "true",
        );
        if (visible.length <= 1 || candidates.length === 0) break;
        candidates[candidates.length - 1].hidden = true;
        const next = tagPills.filter((pill) => pill.hidden).length;
        if (next === hidden) break;
        hidden = next;
        renderTagToggle(hidden);
      }
    } else {
      hidden = tagPills.filter((pill) => pill.hidden).length;
      renderTagToggle(hidden);
    }
  }
  moreTags.onclick = () => {
    tagsExpanded = !tagsExpanded;
    layoutTags();
  };
  document.addEventListener("localechange", () => {
    // Localized labels change width, so re-measure the first row instead of
    // only swapping the toggle copy (which could strand it on row 2).
    if (rail.clientWidth > 0) layoutTags();
    else {
      renderTagToggle(tagPills.filter((pill) => pill.hidden).length);
      syncEdgeFade();
    }
  });
  let tagFrame = 0;
  function scheduleTagLayout() {
    if (!tagFrame)
      tagFrame = requestAnimationFrame(() => {
        tagFrame = 0;
        layoutTags();
      });
  }
  window.addEventListener("resize", scheduleTagLayout);
  // The persisted rail changes width both via the splitter and when the drawer
  // opens; relayout the first tag row once per settled inline size.
  let lastTagWidth = rail.clientWidth;
  if ("ResizeObserver" in window) {
    const tagObserver = new ResizeObserver((entries) => {
      const width = entries[entries.length - 1]?.contentRect.width ?? rail.clientWidth;
      if (Math.abs(width - lastTagWidth) < 1) return;
      lastTagWidth = width;
      scheduleTagLayout();
    });
    tagObserver.observe(rail);
    const fadeObserver = new ResizeObserver(syncEdgeFade);
    fadeObserver.observe(rail);
    for (const child of rail.children) {
      if (!child.matches(".tree-fade-bottom")) fadeObserver.observe(child);
    }
  }
  const postLinks = rail.querySelectorAll<HTMLAnchorElement>("[data-post]");
  const categoryLinks = new Map<string, HTMLAnchorElement>();
  for (const link of postLinks)
    if (link.closest('[data-group="categories"]'))
      categoryLinks.set(link.dataset.post!, link);

  const moving = new Map<HTMLElement, () => void>();
  function settleBranches(relativeTo?: HTMLElement) {
    for (const [node, settle] of moving) {
      if (node === relativeTo) continue;
      if (!relativeTo || node.contains(relativeTo) || relativeTo.contains(node))
        settle();
    }
  }

  type Disclosure = {
    branches: HTMLElement;
    start: (height: number, margin: string) => Animation;
  };
  // Reveal can open multiple levels. Read every natural size before applying
  // any animated heights, so a parent includes its fully expanded children.
  function playDisclosures(batch: Disclosure[]) {
    const sizes = batch.map(({ branches }) => ({
      // scrollHeight alone rounds fractional line boxes to whole pixels.
      height: branches.getBoundingClientRect().height || branches.scrollHeight,
      margin: getComputedStyle(branches).marginBottom,
    }));
    return batch.map(({ start }, i) => start(sizes[i].height, sizes[i].margin));
  }

  const branchNodes = rail.querySelectorAll<HTMLElement>(".tree-branch");
  const folders = Array.from(branchNodes, (folder) => {
    const path = folder.dataset.folderPath!;
    const branches = folder.querySelector<HTMLElement>(":scope > .branches")!;
    const twisty = folder.querySelector<HTMLButtonElement>(".twisty")!;
    const folderPath = folder.querySelector<SVGPathElement>(
      ":scope > .branch-row > .branch-link > svg > path",
    )!;
    const number = folder.querySelector(".number")!;
    const seriesBranch = folder.dataset.series === "true";
    // Parent totals include all descendants, even when a child is collapsed.
    const links = branches.querySelectorAll<HTMLAnchorElement>("[data-post]");
    let animation: Animation | undefined;
    let generation = 0;
    function settle() {
      generation++;
      animation?.cancel();
      animation = undefined;
      moving.delete(branches);
      const closed = folder.dataset.open !== "true";
      branches.hidden = closed;
      branches.inert = closed;
      const style = branches.style;
      style.overflow = "";
      style.height = "";
      style.marginBottom = "";
      style.opacity = "";
      style.transform = "";
      syncEdgeFade();
    }
    function expand(open: boolean, animate = false, batch?: Disclosure[]) {
      const motion =
        animate && !reduced.matches && typeof branches.animate === "function";
      if (motion) settleBranches(branches);
      // Capture the interpolated values while the previous effect still applies.
      const live =
        motion && (animation || !open) ? getComputedStyle(branches) : null;
      const from = live
        ? {
            height: branches.getBoundingClientRect().height + "px",
            marginBottom: live.marginBottom,
            opacity: live.opacity,
            transform: live.transform === "none" ? "translateY(0)" : live.transform,
          }
        : {
            height: "0px",
            marginBottom: "0px",
            opacity: 0,
            transform: "translateY(-3px)",
          };

      if (!open && branches.contains(document.activeElement))
        twisty.focus({ preventScroll: true });
      branches.inert = !open;
      twisty.setAttribute("aria-expanded", String(open));
      folder.dataset.open = String(open);
      folderPath.setAttribute(
        "d",
        seriesBranch
          ? iconPaths["book-open"]
          : iconPaths[open ? "folder-open" : "folder"],
      );
      if (!motion) return settle();

      const token = ++generation;
      animation?.cancel();
      animation = undefined;
      moving.delete(branches);
      branches.hidden = false;
      branches.style.overflow = "clip";
      function start(height: number, margin: string) {
        syncEdgeFade();
        const to = {
          height: open ? height + "px" : "0px",
          marginBottom: open ? margin : "0px",
          opacity: open ? 1 : 0,
          transform: open ? "translateY(0)" : "translateY(-2px)",
        };
        animation = branches.animate([from, to], {
          duration: open ? 180 : 140,
          easing:
            getComputedStyle(branches).getPropertyValue("--ease-out").trim() ||
            "ease-out",
          fill: "both",
        });
        moving.set(branches, settle);
        animation.onfinish = animation.oncancel = () => {
          if (token === generation) settle();
        };
        return animation;
      }
      if (batch) batch.push({ branches, start });
      else playDisclosures([{ branches, start }]);
    }
    return { folder, path, links, number, expand, twisty, branches };
  });
  const foldersKey = "sz:tree-folders:v1";
  const foldersStore = createStore<string[]>(foldersKey, (value) => {
    if (!Array.isArray(value)) return undefined;
    const paths: string[] = [];
    for (const path of value) {
      if (
        typeof path !== "string" ||
        path.length > 240 ||
        !path.startsWith("/") ||
        /[\u0000-\u001f]/.test(path)
      )
        continue;
      if (!paths.includes(path)) paths.push(path);
      if (paths.length >= 200) break;
    }
    return paths;
  });
  const folderPaths = new Set(folders.map((entry) => entry.path));
  function readCollapsed() {
    return new Set((foldersStore.read() ?? []).filter((path) => folderPaths.has(path)));
  }
  let collapsed = readCollapsed();
  // The store broadcasts synchronously. Interactive callers own their own
  // disclosure changes, but subsequent storage events still render every folder.
  let writingFolders = false;
  function saveInteractive(paths: Set<string>) {
    writingFolders = true;
    try {
      foldersStore.write([...paths].sort());
    } finally {
      writingFolders = false;
    }
  }
  window.addEventListener("sz:store-change", (event) => {
    const { key } = (event as CustomEvent).detail;
    if (key !== foldersKey && key !== null) return;
    collapsed = readCollapsed();
    if (!writingFolders) render();
  });
  for (const { path, expand, twisty } of folders) {
    twisty.onclick = () => {
      const open = twisty.getAttribute("aria-expanded") !== "true";
      // Merge this choice with any writes whose storage event is still pending.
      const latest = readCollapsed();
      if (open) latest.delete(path);
      else latest.add(path);
      saveInteractive(latest);
      expand(open, true);
    };
    expand(!collapsed.has(path));
  }
  document.getElementById("tree-collapse-all")!.onclick = () => {
    foldersStore.write([...folderPaths].sort());
  };
  function isFilteredOut(link: HTMLElement) {
    return link.hidden || Boolean(link.closest(".tree-branch[hidden], [data-group][hidden]"));
  }
  function locateCurrent() {
    const links = currentLinks();
    if (!links.length) return;
    if (hasActiveFilters(filterState()) && links.every(isFilteredOut)) {
      locateStatus.hidden = false;
      // Expose the empty live region before inserting its announcement.
      requestAnimationFrame(() => requestAnimationFrame(renderLocateMessage));
      return;
    }
    const latest = readCollapsed();
    const newlyOpened = new Set<(typeof folders)[number]>();
    let changed = false;
    for (const link of links) {
      if (isFilteredOut(link)) continue;
      const closed: (typeof folders)[number][] = [];
      let branch = link.closest<HTMLElement>(".tree-branch");
      while (branch) {
        const path = branch.dataset.folderPath;
        if (path && latest.delete(path)) changed = true;
        const entry = folders.find((item) => item.folder === branch);
        if (entry && entry.folder.dataset.open !== "true") closed.push(entry);
        branch =
          branch.parentElement?.closest<HTMLElement>(".tree-branch") ?? null;
      }
      // Capture a closing parent's live frame before a child settles relatives.
      for (const entry of closed.reverse()) newlyOpened.add(entry);
    }
    if (changed) saveInteractive(latest);
    const batch: Disclosure[] = [];
    for (const entry of newlyOpened) entry.expand(true, true, batch);
    if (!batch.length) return revealCurrent();
    // Reduced motion finishes the reveal instantly. A new click, filter or
    // navigation instead cancels the request to scroll.
    Promise.all(playDisclosures(batch).map((animation) => animation.finished))
      .then(revealCurrent, () => {
        if (reduced.matches) revealCurrent();
      });
  }
  reveal.onclick = locateCurrent;
  locateClear.onclick = () => {
    reveal.focus({ preventScroll: true });
    clearFilters();
    locateCurrent();
  };
  function filterState() {
    return {
      query: input.value,
      category: "",
      subcategory: "",
      tags: [...selected],
      sort: sort.value as SortKey,
    };
  }
  function render() {
    hideLocateStatus();
    const state = filterState();
    const matches = sortCatalog(
      filterCatalog(catalog, state),
      state.sort,
    );
    const query = input.value.trim().toLowerCase();
    const active = hasActiveFilters(state);
    const visible = new Set(matches.map((item) => item.id));
    let direct = 0;
    for (const { link, name, ids, count } of directLinks) {
      link.hidden = !query || !name.includes(query);
      if (link.hidden) continue;
      const total = ids.filter((id) => visible.has(id)).length;
      link.hidden = total === 0;
      if (!total) continue;
      count.textContent = String(total);
      direct++;
    }
    matchList.hidden = !query;
    counts = query ? { articles: visible.size, direct } : undefined;
    renderSummary();
    clear.hidden = !active;
    empty.hidden = matches.length > 0;
    for (const pill of tagControls)
      pill.setAttribute(
        "aria-pressed",
        String(selected.has(pill.dataset.treeTag ?? pill.dataset.matchTag!)),
      );
    // Series links stay in the chapter order supplied by journal().
    for (const link of postLinks) link.hidden = !visible.has(link.dataset.post!);
    for (const { folder, path, links, number, expand } of folders) {
      let total = 0;
      for (const link of links) if (!link.hidden) total++;
      number.textContent = String(total);
      folder.hidden = !total;
      expand((active && total > 0) || !collapsed.has(path));
    }
    // Settle focus before reordering links, which can blur the active post.
    for (const item of matches) {
      const link = categoryLinks.get(item.id)!;
      link.parentElement!.append(link);
    }
    for (const group of rail.querySelectorAll<HTMLElement>("[data-group]"))
      group.hidden = !group.querySelector(":scope > .tree-branch:not([hidden])");
    // A tag selected while the row is collapsed stays in view.
    layoutTags();
  }
  function clearFilters() {
    input.value = "";
    selected.clear();
    render();
  }
  function reset() {
    clearFilters();
    input.focus();
  }
  tagControls.forEach(
    (pill) =>
      (pill.onclick = () => {
        const tag = pill.dataset.treeTag ?? pill.dataset.matchTag!;
        if (selected.has(tag)) selected.delete(tag);
        else selected.add(tag);
        render();
      }),
  );
  input.addEventListener("input", (event) => {
    if (!event.isComposing) render();
  });
  input.addEventListener("compositionend", render);
  sort.onchange = render;
  clear.onclick = reset;
  empty.querySelector("button")!.onclick = reset;
  controls.hidden = false;
  layoutTags();
  syncCurrent();
  if (desktop.matches) document.fonts.ready.then(revealCurrent);
}
