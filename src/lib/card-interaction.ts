const INTERACTIVE_SELECTOR =
  'a[href], button, input, select, textarea, label, summary, details, [role="button"], [role="link"], [contenteditable]';
const PRIMARY_SELECTOR = "a[data-card-primary][href]";

interface Gesture {
  card: HTMLElement;
  pointerId: number;
  x: number;
  y: number;
  moved: boolean;
  cancelled: boolean;
  onPrimary: boolean;
  selectionOnDown: string;
  completedUp: boolean;
}

function selectionInCard(card: HTMLElement): string {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) return "";
  const parts: string[] = [];
  for (let i = 0; i < sel.rangeCount; i++) {
    const range = sel.getRangeAt(i);
    if (!range.collapsed && range.intersectsNode(card)) {
      const text = range.toString().trim();
      if (text) parts.push(text);
    }
  }
  return parts.join("\n");
}

function hasSelectionInCard(card: HTMLElement): boolean {
  return selectionInCard(card).length > 0;
}

function eligible(event: MouseEvent) {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

function isCardControl(card: HTMLElement, target: Element) {
  // Archive rows live inside a year disclosure. Only controls within the row opt out.
  return card.contains(target.closest(INTERACTIVE_SELECTOR));
}

let bound = false;

export function bindCardInteractions() {
  if (bound) return;
  bound = true;

  const activePointers = new Set<number>();
  let gesture: Gesture | null = null;
  let forwarding = false;

  function cancelGesture() {
    if (!gesture) return;
    gesture.cancelled = true;
    delete gesture.card.dataset.cardPressed;
  }

  function reset() {
    activePointers.clear();
    cancelGesture();
    gesture = null;
  }

  function onPointerDown(event: PointerEvent) {
    activePointers.add(event.pointerId);
    if (activePointers.size > 1) {
      cancelGesture();
      return;
    }
    if (gesture) delete gesture.card.dataset.cardPressed;
    gesture = null;
    const target = event.target;
    if (!eligible(event) || !(target instanceof Element)) return;
    const card = target.closest<HTMLElement>("[data-navigable-card]");
    if (!card) return;
    const onPrimary = !!target.closest(PRIMARY_SELECTOR);
    if (!onPrimary && isCardControl(card, target)) return;

    gesture = {
      card,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false,
      cancelled: false,
      onPrimary,
      selectionOnDown: selectionInCard(card),
      completedUp: false,
    };
    if (!onPrimary) card.dataset.cardPressed = "true";
  }

  function trackMovement(event: PointerEvent) {
    if (!gesture || gesture.pointerId !== event.pointerId || gesture.moved) return;
    if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 6) {
      gesture.moved = true;
      delete gesture.card.dataset.cardPressed;
    }
  }

  function onPointerUp(event: PointerEvent) {
    activePointers.delete(event.pointerId);
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    delete gesture.card.dataset.cardPressed;
    trackMovement(event);
    // Keep the result for click, or discard it at the next pointerdown.
    gesture.completedUp = true;
  }

  function onClick(event: MouseEvent) {
    if (forwarding) return;
    const g = gesture;
    gesture = null;
    if (g) delete g.card.dataset.cardPressed;
    const target = event.target;
    if (!eligible(event) || event.detail === 0 || !(target instanceof Element)) return;
    const card = target.closest<HTMLElement>("[data-navigable-card]");
    if (!card) return;

    if (target.closest(PRIMARY_SELECTOR)) {
      const validPrimary =
        !!g &&
        g.card === card &&
        g.onPrimary &&
        g.completedUp &&
        !g.moved &&
        !g.cancelled &&
        activePointers.size === 0;
      // WebKit can leave an earlier selection intact on a clean headline click.
      const currentSelection = selectionInCard(card);
      if (
        !validPrimary ||
        (currentSelection.length > 0 &&
          (event.detail > 1 || currentSelection !== g.selectionOnDown))
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (isCardControl(card, target)) return;
    if (!g || g.card !== card || !g.completedUp || g.moved || g.cancelled) return;
    if (hasSelectionInCard(card)) return;
    const primary = card.querySelector<HTMLAnchorElement>(PRIMARY_SELECTOR);
    if (!primary) return;
    forwarding = true;
    try {
      primary.click();
    } finally {
      forwarding = false;
    }
  }

  document.addEventListener("pointerdown", onPointerDown);
  document.addEventListener("pointermove", trackMovement, { passive: true });
  document.addEventListener("pointerup", onPointerUp, { passive: true });
  document.addEventListener("pointercancel", (event) => {
    activePointers.delete(event.pointerId);
    cancelGesture();
  });
  window.addEventListener("scroll", cancelGesture, { capture: true, passive: true });
  window.addEventListener("blur", reset);
  document.addEventListener("astro:before-swap", reset);
  // Suppress dragged headline clicks before ClientRouter's bubble listener.
  document.addEventListener("click", onClick, true);
}
