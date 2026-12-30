import {
  currentScope,
  currentUserPrefs,
  effectiveMeasure,
  resetScopePref,
  SCOPE_CONFIGS,
  updateLayoutPref,
  type LayoutWidthPref,
} from "./prefs";
import { currentLocale, translate } from "./i18n";

let activeCancel: (() => void) | undefined;

// Restores any active resize draft regardless of astro:before-swap listener order.
export function cancelActiveLayoutDrag(): void {
  activeCancel?.();
}

export function initLayoutResize(container: HTMLElement, signal: AbortSignal): void {
  const scope = (container.dataset.layoutScope || currentScope()) as ReturnType<typeof currentScope>;
  const handles = Array.from(container.querySelectorAll<HTMLElement>("[data-layout-edge]"));
  if (!handles.length) return;

  const root = document.documentElement;
  const column = container.closest<HTMLElement>(".page-column") ?? container.parentElement!;
  const config = SCOPE_CONFIGS[scope];
  const isReader = scope === "reader";
  const aside = () => container.querySelector<HTMLElement>(":scope > aside.toc");

  function availableWidth() {
    // Non-reader main.wrap subtracts 2 * clamp(1.25rem, 3.5vw, 2.75rem).
    let reserve = Math.ceil(2 * Math.min(44, Math.max(20, window.innerWidth * 0.035)));
    if (isReader) {
      // Match the Focus Mode grid's margin, handle and figure gap on each side.
      reserve = root.dataset.focus === "true" && window.innerWidth > 1092 ? 80 : 24;
      const toc = aside();
      if (toc && getComputedStyle(toc).display !== "none") {
        reserve += Math.ceil(toc.getBoundingClientRect().width);
        reserve += parseFloat(getComputedStyle(container).columnGap) || 32;
      }
    }
    return Math.max(config.min, Math.min(config.max, Math.floor(column.clientWidth - reserve)));
  }

  const leftHandle = handles.find((handle) => handle.dataset.layoutEdge === "left");
  function syncGutterGuard() {
    if (!leftHandle) return;
    const splitter = document.getElementById("sidebar-resize");
    const clear =
      !splitter ||
      getComputedStyle(splitter).display === "none" ||
      leftHandle.parentElement!.getBoundingClientRect().left - splitter.getBoundingClientRect().right >= (isReader ? 28 : 32);
    leftHandle.hidden = !clear;
    leftHandle.tabIndex = clear ? 0 : -1;
  }

  function canUseHandles() {
    syncGutterGuard();
    return window.innerWidth > 930 && handles.some((handle) => !handle.hidden && getComputedStyle(handle).display !== "none");
  }

  function sync() {
    const pref = currentUserPrefs().layouts[scope];
    const value = effectiveMeasure(scope) ?? pref.measure;
    for (const handle of handles) {
      handle.setAttribute("aria-valuemin", String(config.min));
      handle.setAttribute("aria-valuemax", String(config.max));
      handle.setAttribute("aria-valuenow", String(value));
      handle.setAttribute("aria-valuetext", pref.width === "full" ? translate(currentLocale(), "widthFullValue", value) : `${value}px`);
    }
    syncGutterGuard();
  }

  function target(start: number, delta: number) {
    const available = availableWidth();
    const next = delta < 0
      ? Math.min(start, available) + delta
      : Math.max(start, Math.min(start + delta, available));
    return Math.max(config.min, Math.min(config.max, next));
  }

  type Drag = {
    edge: string;
    id: number;
    startX: number;
    startMeasure: number;
    pendingX: number;
    startedFull: boolean;
    startPref: LayoutWidthPref;
  };
  let drag: Drag | undefined;
  let frame = 0;

  function stop() {
    delete root.dataset.resizingLayout;
    delete root.dataset.resizingReader;
    for (const handle of handles) delete handle.dataset.dragging;
  }

  function cancelDrag(restore = true) {
    if (!drag) return;
    const active = drag;
    drag = undefined;
    cancelAnimationFrame(frame);
    frame = 0;
    if (restore) updateLayoutPref(scope, active.startPref, false);
    for (const handle of handles) {
      if (handle.hasPointerCapture(active.id)) {
        try { handle.releasePointerCapture(active.id); } catch {}
      }
    }
    stop();
  }

  function finish(event?: PointerEvent) {
    if (!drag || (event && event.pointerId !== drag.id)) return;
    const active = drag;
    drag = undefined;
    cancelAnimationFrame(frame);
    frame = 0;
    const moved = event?.type === "pointerup" && event.clientX !== active.startX;
    if (moved) {
      const delta = (active.edge === "left" ? -2 : 2) * (event!.clientX - active.startX);
      applyDrag(active, delta, true);
    } else {
      // A return to the origin (or a cancelled rAF before pointerup) must not
      // leave non-persisted intermediate drag values in livePrefs or on :root.
      updateLayoutPref(scope, active.startPref, event?.type === "pointerup");
    }
    for (const handle of handles) {
      if (handle.hasPointerCapture(active.id)) {
        try { handle.releasePointerCapture(active.id); } catch {}
      }
    }
    stop();
  }

  // Outward motion from Full cannot widen past the available space, so the
  // preference stays Full; only an inward step trades Full for a custom
  // measure. A drag that returns to its origin restores Full as well.
  function applyDrag(active: Drag, delta: number, persist: boolean) {
    if (active.startedFull && delta >= 0) {
      updateLayoutPref(scope, { width: "full" }, persist);
      return;
    }
    updateLayoutPref(scope, { measure: target(active.startMeasure, delta) }, persist);
  }

  for (const handle of handles) {
    handle.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "touch") return;
      if (!event.isPrimary || event.button !== 0 || !canUseHandles()) return;
      cancelDrag(false);
      event.preventDefault();
      handle.focus({ preventScroll: true });
      handle.setPointerCapture(event.pointerId);
      handle.dataset.dragging = "true";
      root.dataset.resizingLayout = "";
      if (isReader) root.dataset.resizingReader = "";
      const pref = currentUserPrefs().layouts[scope];
      drag = {
        edge: handle.dataset.layoutEdge || "right",
        id: event.pointerId,
        startX: event.clientX,
        startMeasure: pref.width === "full" ? effectiveMeasure(scope) ?? pref.measure : pref.measure,
        pendingX: event.clientX,
        startedFull: pref.width === "full",
        startPref: { width: pref.width, measure: pref.measure },
      };
    }, { signal });

    handle.addEventListener("pointermove", (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      drag.pendingX = event.clientX;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!drag) return;
        const delta = (drag.edge === "left" ? -2 : 2) * (drag.pendingX - drag.startX);
        applyDrag(drag, delta, false);
        sync();
      });
    }, { signal });

    handle.addEventListener("pointerup", finish, { signal });
    handle.addEventListener("pointercancel", finish, { signal });
    handle.addEventListener("lostpointercapture", finish, { signal });

    handle.addEventListener("dblclick", (event) => {
      if (!canUseHandles()) return;
      event.preventDefault();
      cancelDrag(false);
      resetScopePref(scope);
    }, { signal });

    handle.addEventListener("keydown", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const pref = currentUserPrefs().layouts[scope];
      const current = pref.width === "full" ? effectiveMeasure(scope) ?? pref.measure : pref.measure;
      let next: number | undefined;
      if (event.key === "ArrowLeft") next = target(current, -config.step);
      else if (event.key === "ArrowRight") next = target(current, config.step);
      else if (event.key === "Home") next = config.min;
      else if (event.key === "End") next = config.max;
      if (next === undefined) return;
      event.preventDefault();
      if (pref.width === "full" && next >= current) {
        updateLayoutPref(scope, { width: "full" });
        return;
      }
      updateLayoutPref(scope, { measure: next });
    }, { signal });
  }

  window.addEventListener("blur", () => cancelDrag(), { signal });
  window.addEventListener("resize", sync, { signal });
  window.addEventListener("readingprefschange", sync, { signal });
  document.addEventListener("localechange", sync, { signal });
  const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(sync);
  observer?.observe(column);
  const cancel = () => cancelDrag(true);
  activeCancel = cancel;
  signal.addEventListener("abort", () => {
    if (activeCancel === cancel) activeCancel = undefined;
    observer?.disconnect();
    cancelDrag(true);
  }, { once: true });
  sync();
}
