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
    // Match the TOC track's 225px grid maximum so drag limits never lag behind.
    return 225 + columnGap();
  }

  function maxAvailable() {
    // main.wrap[data-layout="reader"] keeps at least 1rem side gutters inside the
    // page column, so capping to its content box prevents any horizontal overflow.
    const availableMain = pageColumn.clientWidth - 32;
    const limit = Math.floor(availableMain - tocReserve());
    return Math.max(MEASURE_MIN, Math.min(MEASURE_MAX, limit));
  }

  function canUseHandles() {
    return (
      window.innerWidth > 930 &&
      handles.some((h) => getComputedStyle(h).display !== "none")
    );
  }

  function sync() {
    const measure = currentPrefs().measure;
    for (const handle of handles) {
      handle.setAttribute("aria-valuenow", String(measure));
      handle.setAttribute("aria-valuetext", measure + "px");
    }
  }

  let drag:
    | { edge: string; id: number; startX: number; startMeasure: number; pendingX: number }
    | undefined;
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
    const currentMeasure = currentPrefs().measure;
    if (event && event.type === "pointerup") {
      const desired = Math.round(
        active.startMeasure +
          (active.edge === "left" ? -2 : 2) * (event.clientX - active.startX),
      );
      updatePrefs({ measure: Math.min(maxAvailable(), Math.max(MEASURE_MIN, desired)) });
    } else {
      // Persist the last live position on cancel/lost capture.
      updatePrefs({ measure: currentMeasure });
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
          const desired = Math.round(
            drag.startMeasure +
              (drag.edge === "left" ? -2 : 2) * (drag.pendingX - drag.startX),
          );
          const measure = Math.min(maxAvailable(), Math.max(MEASURE_MIN, desired));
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
        updatePrefs({
          measure: Math.min(maxAvailable(), Math.max(MEASURE_MIN, next)),
        });
      },
      { signal },
    );
  }

  window.addEventListener("blur", () => finish(), { signal });
  window.addEventListener("resize", sync, { signal });
  window.addEventListener("readingprefschange", sync, { signal });
  signal.addEventListener(
    "abort",
    () => {
      drag = undefined;
      cancelAnimationFrame(frame);
      stopVisualDrag();
    },
    { once: true },
  );
  sync();
}
