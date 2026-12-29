function panelFor(trigger: HTMLButtonElement) {
  return document.getElementById(trigger.getAttribute("aria-controls")!)!;
}

// Catalog history and reset actions also update the control without firing change.
export function setSelection(trigger: HTMLButtonElement, value: string) {
  trigger.value = value;
  for (const option of panelFor(trigger).querySelectorAll<HTMLElement>(
    '[role="option"]',
  )) {
    const selected = option.dataset.value === value;
    option.setAttribute("aria-selected", String(selected));
    if (selected)
      trigger.querySelector(".select-value")!.textContent =
        option.textContent!.trim();
  }
}

export function bindDropdown(
  trigger: HTMLButtonElement,
  commit: (value: string) => void,
  parentSignal?: AbortSignal,
) {
  const panel = panelFor(trigger);
  if (!("popover" in HTMLElement.prototype)) {
    panel.hidden = true;
    trigger.disabled = true;
    return;
  }
  const options = Array.from(
    panel.querySelectorAll<HTMLElement>('[role="option"]'),
  );
  const controller = new AbortController();
  const { signal } = controller;
  const open = () => panel.matches(":popover-open");

  function position() {
    const rect = trigger.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    const edge = 8,
      gap = 6;
    if (!rect.width || rect.bottom <= 0 || rect.top >= height) {
      const restore = panel.contains(document.activeElement);
      panel.hidePopover();
      if (restore) trigger.focus({ preventScroll: true });
      return;
    }
    panel.style.minWidth = Math.min(rect.width, width - edge * 2) + "px";
    const below = height - rect.bottom - gap - edge;
    const above = rect.top - gap - edge;
    const flip = below < panel.scrollHeight + 2 && above > below;
    panel.dataset.placement = flip ? "top" : "bottom";
    panel.style.maxHeight = Math.max(0, flip ? above : below) + "px";
    panel.style.left =
      Math.max(edge, Math.min(rect.left, width - panel.offsetWidth - edge)) +
      "px";
    panel.style.top =
      (flip ? rect.top - gap - panel.offsetHeight : rect.bottom + gap) + "px";
    const focused = options.find((option) => option === document.activeElement);
    if (focused) reveal(focused);
  }

  function activate(option: HTMLElement) {
    option.focus({ preventScroll: true });
    reveal(option);
  }
  function reveal(option: HTMLElement) {
    if (option.offsetTop < panel.scrollTop) panel.scrollTop = option.offsetTop;
    else if (
      option.offsetTop + option.offsetHeight >
      panel.scrollTop + panel.clientHeight
    )
      panel.scrollTop =
        option.offsetTop + option.offsetHeight - panel.clientHeight;
  }
  function close() {
    panel.hidePopover();
    trigger.focus({ preventScroll: true });
    trigger.scrollIntoView({ block: "nearest", behavior: "instant" });
  }
  function choose(option: HTMLElement) {
    const value = option.dataset.value!;
    close();
    if (trigger.value !== value) commit(value);
  }

  panel.addEventListener(
    "beforetoggle",
    (event) => {
      const opening = (event as ToggleEvent).newState === "open";
      trigger.setAttribute("aria-expanded", String(opening));
      if (!opening) delete panel.dataset.placement;
    },
    { signal },
  );
  trigger.addEventListener(
    "click",
    (event) => {
      // Focus synchronously so the next keystroke always reaches the listbox.
      event.preventDefault();
      panel.togglePopover({ source: trigger });
      if (!open()) return;
      position();
      if (open())
        activate(
          options.find((item) => item.dataset.value === trigger.value) ??
            options[0],
        );
    },
    { signal },
  );
  trigger.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (!open()) trigger.click();
      }
    },
    { signal },
  );
  panel.addEventListener(
    "click",
    (event) => {
      const option = (event.target as Element).closest<HTMLElement>(
        '[role="option"]',
      );
      if (option) choose(option);
    },
    { signal },
  );
  panel.addEventListener(
    "keydown",
    (event) => {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey)
        return;
      const index = options.indexOf(document.activeElement as HTMLElement);
      const last = options.length - 1;
      let next = index;
      switch (event.key) {
        case "Tab":
          close();
          return;
        case "Escape":
          event.stopPropagation();
          close();
          break;
        case "Enter":
        case " ":
          if (index >= 0) choose(options[index]);
          break;
        case "ArrowDown":
          next = Math.min(last, index + 1);
          break;
        case "ArrowUp":
          next = Math.max(0, index - 1);
          break;
        case "Home":
          next = 0;
          break;
        case "End":
          next = last;
          break;
        default: {
          if (event.key.length !== 1) return;
          const ordered = [
            ...options.slice(index + 1),
            ...options.slice(0, index + 1),
          ];
          const match = ordered.find((item) =>
            item
              .textContent!.trim()
              .toLowerCase()
              .startsWith(event.key.toLowerCase()),
          );
          if (match) activate(match);
          return;
        }
      }
      event.preventDefault();
      if (next !== index) activate(options[next]);
    },
    { signal },
  );

  const reposition = () => {
    if (open()) position();
  };
  window.addEventListener("resize", reposition, { signal });
  window.addEventListener(
    "scroll",
    (event) => {
      if (event.target !== panel) reposition();
    },
    { capture: true, signal },
  );
  const observer = new ResizeObserver(reposition);
  observer.observe(trigger);
  observer.observe(panel);
  const cleanup = () => {
    controller.abort();
    observer.disconnect();
  };
  parentSignal?.addEventListener("abort", cleanup, { once: true });
  return cleanup;
}

const boundMenus = new WeakSet<HTMLButtonElement>();

export function bindSelectMenu(
  trigger: HTMLButtonElement,
  signal?: AbortSignal,
) {
  if (boundMenus.has(trigger)) return;
  boundMenus.add(trigger);
  const refresh = () => setSelection(trigger, trigger.value);
  refresh();
  document.addEventListener(
    "localechange",
    refresh,
    signal ? { signal } : undefined,
  );
  bindDropdown(
    trigger,
    (value) => {
      setSelection(trigger, value);
      trigger.dispatchEvent(new Event("change", { bubbles: true }));
    },
    signal,
  );
}
