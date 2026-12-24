// Focus handoff for navigations that start inside a temporary overlay (command
// palette or mobile knowledge drawer). Their normal close-to-trigger restoration
// would land keyboard users back in the header instead of the new article.
// Scoped strictly to overlay navigation lifetime — no wall-clock timers.
export type OverlaySource = "search" | "drawer";

let pendingSource: OverlaySource | null = null;
let suppressRestore = false;

if (
  typeof window !== "undefined" &&
  !(window as unknown as Record<string, boolean>).__szNavFocusBound
) {
  (window as unknown as Record<string, boolean>).__szNavFocusBound = true;
  document.addEventListener("astro:before-preparation", (event) => {
    const signal = (event as Event & { signal?: AbortSignal }).signal;
    signal?.addEventListener(
      "abort",
      () => {
        pendingSource = null;
        suppressRestore = false;
      },
      { once: true },
    );
  });
  document.addEventListener("astro:after-swap", () => {
    // Trigger-focus suppression ends once the new page has settled; pendingSource
    // is consumed separately by Layout's after-swap focus handoff.
    suppressRestore = false;
  });
}

export function requestContentFocus(source: OverlaySource) {
  pendingSource = source;
  suppressRestore = true;
}

export function cancelContentFocus(source?: OverlaySource) {
  if (!source || pendingSource === source) {
    pendingSource = null;
    suppressRestore = false;
  }
}

export function suppressTriggerFocus(source: OverlaySource) {
  return suppressRestore && pendingSource === source;
}

export function consumeContentFocus() {
  const pending = pendingSource !== null;
  pendingSource = null;
  suppressRestore = false;
  return pending;
}
