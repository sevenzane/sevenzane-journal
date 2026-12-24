import {
  DEFAULT_PREFS,
  MEASURE_MAX,
  MEASURE_MIN,
  MEASURE_STEP,
  currentPrefs,
  updatePrefs,
} from "./prefs";

// Symmetric article edge resizing: dragging either boundary changes the single
// reading measure, so both edges move outward/inward around the centered column.
export function initReaderResize(
  reader: HTMLElement,
  signal: AbortSignal,
): void {
  const handles = Array.from(
    reader.querySelectorAll<HTMLElement>("[data-reader-edge]"),
  );
  if (!handles.length) return;
  const root = document.documentElement;
  const pageColumn = reader.closest<HTMLElement>(".page-column") ??
    reader.parentElement!;

  function columnGap() {
    return parseFloat(getComputedStyle(reader).columnGap) || 32;
  }

  function tocReserve() {
    const aside = reader.querySelector<HTMLElement>(":scope > aside.toc");
    if (!aside || getComputedStyle(aside).display === "none") return 0;
    // Use the rendered TOC track width (180px on mid containers, up to 225px wide).
    return Math.ceil(aside.getBoundingClientRect().width) + columnGap();
  }

  function maxAvailable() {
    // Match the two 0.75rem page gutters beside the reader wrap. The adaptive
    // --gutter-reader gap and the rendered TOC track are read live through
    // tocReserve(), and the current wrap grows with the measure, so its
    // rendered width is not a ceiling for outward gestures.
    const limit = Math.floor(pageColumn.clientWidth - 24 - tocReserve());
    return Math.max(MEASURE_MIN, Math.min(MEASURE_MAX, limit));
  }

  // A constrained column shrinks from its visible edge. Returning to the
  // origin or dragging outward must preserve a wider stored preference.
  function target(start: number, available: number, delta: number) {
    if (delta < 0) return Math.min(start, available) + delta;
    return Math.max(start, Math.min(start + delta, available));
  }

  const leftHandle = handles.find((h) => h.dataset.readerEdge === "left");
  function syncGutterGuard() {
    if (!leftHandle) return;
    const splitter = document.getElementById("sidebar-resize");
    if (!splitter || getComputedStyle(splitter).display === "none") {
      leftHandle.hidden = false;
      leftHandle.tabIndex = 0;
      return;
    }
    // The 12px left handle sits at [articleLeft-16, articleLeft-4];
    // require >=4px clearance from splitterBox.right (total >=20px) so they never overlap.
    // Measure the parent <article> so a currently hidden handle never latches.
    const articleLeft =
      leftHandle.parentElement!.getBoundingClientRect().left;
    const splitterBox = splitter.getBoundingClientRect();
    const clear = articleLeft - splitterBox.right >= 20;
    leftHandle.hidden = !clear;
    leftHandle.tabIndex = clear ? 0 : -1;
  }

  function canUseHandles() {
    syncGutterGuard();
    return (
      window.innerWidth > 930 &&
      handles.some(
        (h) => !h.hidden && getComputedStyle(h).display !== "none",
      )
    );
  }

  function sync() {
    const measure = currentPrefs().measure;
    for (const handle of handles) {
      handle.setAttribute("aria-valuenow", String(measure));
      handle.setAttribute("aria-valuetext", measure + "px");
    }
    syncGutterGuard();
  }

  type Drag = {
    edge: string;
    id: number;
    startX: number;
    startMeasure: number;
    available: number;
    pendingX: number;
  };
  function dragTarget(active: Drag, x: number) {
    const delta = (active.edge === "left" ? -2 : 2) * (x - active.startX);
    return target(active.startMeasure, active.available, delta);
  }
  let drag: Drag | undefined;
  let frame = 0;

  function stopVisualDrag() {
    delete root.dataset.resizingReader;
    for (const h of handles) delete h.dataset.dragging;
  }

  function finish(event?: PointerEvent) {
    if (!drag) return;
    const active = drag;
    if (event && event.pointerId !== active.id) return;
    drag = undefined;
    cancelAnimationFrame(frame);
    frame = 0;
    if (event?.type === "pointerup") {
      updatePrefs({ measure: dragTarget(active, event.clientX) });
    } else {
      // Persist the last live position on cancel/lost capture.
      updatePrefs({ measure: currentPrefs().measure });
    }
    for (const h of handles) {
      if (h.hasPointerCapture(active.id)) {
        try {
          h.releasePointerCapture(active.id);
        } catch {}
      }
    }
    stopVisualDrag();
  }

  for (const handle of handles) {
    handle.addEventListener(
      "pointerdown",
      (event) => {
        if (
          !event.isPrimary ||
          event.button !== 0 ||
          !canUseHandles()
        )
          return;
        // Never let a stale unclosed capture block a fresh gesture.
        if (drag) finish();
        event.preventDefault();
        const edge = handle.dataset.readerEdge || "right";
        handle.focus({ preventScroll: true });
        handle.setPointerCapture(event.pointerId);
        handle.dataset.dragging = "true";
        root.dataset.resizingReader = "";
        drag = {
          edge,
          id: event.pointerId,
          startX: event.clientX,
          startMeasure: currentPrefs().measure,
          available: maxAvailable(),
          pendingX: event.clientX,
        };
      },
      { signal },
    );

    handle.addEventListener(
      "pointermove",
      (event) => {
        if (!drag || event.pointerId !== drag.id || handle.dataset.dragging !== "true")
          return;
        drag.pendingX = event.clientX;
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (!drag) return;
          const measure = dragTarget(drag, drag.pendingX);
          if (measure !== currentPrefs().measure)
            updatePrefs({ measure }, false);
          sync();
        });
      },
      { signal },
    );

    handle.addEventListener("pointerup", finish, { signal });
    handle.addEventListener("pointercancel", finish, { signal });
    handle.addEventListener("lostpointercapture", finish, { signal });

    handle.addEventListener(
      "dblclick",
      (event) => {
        if (!canUseHandles()) return;
        event.preventDefault();
        if (drag) {
          drag = undefined;
          cancelAnimationFrame(frame);
          frame = 0;
          stopVisualDrag();
        }
        updatePrefs({
          width: DEFAULT_PREFS.width,
          measure: DEFAULT_PREFS.measure,
        });
      },
      { signal },
    );

    handle.addEventListener(
      "keydown",
      (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const current = currentPrefs().measure;
        let next: number | undefined;
        if (event.key === "ArrowLeft") next = current - MEASURE_STEP;
        else if (event.key === "ArrowRight") next = current + MEASURE_STEP;
        else if (event.key === "Home") next = MEASURE_MIN;
        else if (event.key === "End") next = MEASURE_MAX;
        if (next === undefined) return;
        event.preventDefault();
        updatePrefs({ measure: target(current, maxAvailable(), next - current) });
      },
      { signal },
    );
  }

  window.addEventListener("blur", () => finish(), { signal });
  window.addEventListener("resize", sync, { signal });
  window.addEventListener("readingprefschange", sync, { signal });
  const observer =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => syncGutterGuard())
      : undefined;
  observer?.observe(pageColumn);
  signal.addEventListener(
    "abort",
    () => {
      observer?.disconnect();
      drag = undefined;
      cancelAnimationFrame(frame);
      stopVisualDrag();
    },
    { once: true },
  );
  sync();
}
