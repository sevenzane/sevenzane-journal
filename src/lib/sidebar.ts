export function bindSidebarResize(
  handle: HTMLElement,
  desktop: MediaQueryList,
  toggle: () => void,
  endMotion: () => void,
) {
  const root = document.documentElement;
  const styles = getComputedStyle(root);
  const min = parseInt(styles.getPropertyValue("--sidebar-min"));
  const max = parseInt(styles.getPropertyValue("--sidebar-max"));
  const defaultWidth = Number(handle.getAttribute("aria-valuenow"));
  let width = parseInt(styles.getPropertyValue("--sidebar-width"));
  handle.setAttribute("aria-valuenow", String(width));

  function resize(value: number) {
    width = Math.min(max, Math.max(min, Math.round(value)));
    root.style.setProperty("--sidebar-width", width + "px");
    handle.setAttribute("aria-valuenow", String(width));
  }
  function save() {
    try {
      localStorage.setItem("sidebar-width", String(width));
    } catch {}
  }

  let drag: { id: number; offset: number; pending: number } | undefined;
  let frame = 0;
  function finish() {
    if (!drag) return;
    cancelAnimationFrame(frame);
    frame = 0;
    resize(drag.pending);
    const { id } = drag;
    drag = undefined;
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
    delete root.dataset.resizing;
    save();
  }
  handle.addEventListener("pointerdown", (event) => {
    if (drag || !event.isPrimary || event.button !== 0 || !desktop.matches)
      return;
    endMotion();
    handle.setPointerCapture(event.pointerId);
    drag = {
      id: event.pointerId,
      offset: event.clientX - width,
      pending: width,
    };
    root.dataset.resizing = "";
  });
  handle.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.pending = event.clientX - drag.offset;
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (drag) resize(drag.pending);
      });
  });
  function release(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    if (event.type === "pointerup") drag.pending = event.clientX - drag.offset;
    finish();
  }
  handle.addEventListener("pointerup", release);
  handle.addEventListener("pointercancel", release);
  handle.addEventListener("lostpointercapture", release);
  desktop.addEventListener("change", finish);
  window.addEventListener("blur", finish);

  handle.addEventListener("dblclick", () => {
    resize(defaultWidth);
    save();
  });
  handle.addEventListener("keydown", (event) => {
    if (drag || event.ctrlKey || event.metaKey || event.altKey) return;
    const step = event.shiftKey ? 48 : 16;
    const sizes: Record<string, number> = {
      ArrowLeft: width - step,
      ArrowRight: width + step,
      Home: min,
      End: max,
    };
    if (event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) toggle();
    } else if (Object.hasOwn(sizes, event.key)) {
      event.preventDefault();
      endMotion();
      resize(sizes[event.key]);
      save();
    }
  });
}
