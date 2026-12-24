// The compact navigation disclosure has a single owner so the menu button,
// Escape, outside clicks, focus leaving the group and breakpoint changes all
// agree on one expanded state.
const COMPACT = "(max-width: 930px)";

function parts() {
  return {
    nav: document.querySelector<HTMLElement>("#nav"),
    menu: document.querySelector<HTMLButtonElement>("#menu"),
  };
}

export function navOpen() {
  return !!parts().nav?.classList.contains("expanded");
}

// The mast can only show one disclosure at a time.
function closeSiblings() {
  const panel = document.querySelector<HTMLElement>("#reading-panel");
  if (panel && !panel.hidden) {
    panel.hidden = true;
    document
      .querySelector("#reading-toggle")
      ?.setAttribute("aria-expanded", "false");
  }
  const themes = document.querySelector<HTMLElement>("#theme-options");
  if ("popover" in HTMLElement.prototype && themes?.matches(":popover-open"))
    themes.hidePopover();
}

export function setNavOpen(open: boolean, restore = false) {
  const { nav, menu } = parts();
  if (!nav || !menu) return;
  nav.classList.toggle("expanded", open);
  menu.setAttribute("aria-expanded", String(open));
  if (open) closeSiblings();
  else if (restore) menu.focus({ preventScroll: true });
}

let navBound = false;
export function bindNavMenu() {
  if (navBound) return;
  const { nav, menu } = parts();
  if (!nav || !menu) return;
  navBound = true;
  const compact = matchMedia(COMPACT);
  const inside = (target: EventTarget | null) =>
    target instanceof Node && (menu.contains(target) || nav.contains(target));
  const collapse = (event: Event) => {
    if (navOpen() && !inside(event.target)) setNavOpen(false);
  };

  menu.addEventListener("click", () => setNavOpen(!navOpen()));
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.isComposing || !navOpen()) return;
    setNavOpen(false, true);
  });
  // A click or a focus move out of the menu group closes the disclosure, so no
  // link underneath the panel can ever receive focus while it covers them.
  document.addEventListener("click", collapse);
  document.addEventListener("focusin", collapse);
  compact.addEventListener("change", () => {
    if (!compact.matches) setNavOpen(false);
  });
}
