import { createStore, prepaintRead } from "./storage";

export const FOCUS_KEY = "sz:focus:v1";
const focus = createStore(FOCUS_KEY, (value) =>
  typeof value === "boolean" ? value : undefined,
);

export function focusScript() {
  return `if (${prepaintRead(FOCUS_KEY)} === true) {
    document.documentElement.dataset.focus = "true";
    document.documentElement.dataset.sidebar = "collapsed";
  }`;
}

export function inFocusMode() {
  return document.documentElement.dataset.focus === "true";
}

export function toggleFocusMode() {
  focus.write(!inFocusMode());
}

export function bindFocusMode() {
  function sync() {
    const enabled = focus.read() === true;
    if (enabled === inFocusMode()) return;
    if (enabled) document.documentElement.dataset.focus = "true";
    else delete document.documentElement.dataset.focus;
    window.dispatchEvent(new CustomEvent("journal:sidebar-sync"));
    window.dispatchEvent(new CustomEvent("focusmodechange", { detail: enabled }));
  }

  window.addEventListener("sz:store-change", (event) => {
    const { key } = (event as CustomEvent).detail;
    if (key === FOCUS_KEY || key === null) sync();
  });
  document.addEventListener("keydown", (event) => {
    if (
      event.code !== "KeyF" || !event.altKey || !event.shiftKey ||
      event.ctrlKey || event.metaKey || event.repeat || event.isComposing ||
      (event.target instanceof Element &&
        event.target.closest("input, textarea, select, [contenteditable]")) ||
      document.querySelector("dialog[open]")
    ) return;
    event.preventDefault();
    toggleFocusMode();
  });
  sync();
}
