export type WidthMode = "narrow" | "medium" | "wide";
export interface ReadingPrefs {
  width: WidthMode;
  fontScale: number;
  leading: number;
}
export const STORAGE_KEY = "reading-prefs";
export const DEFAULT_PREFS: ReadingPrefs = {
  width: "medium",
  fontScale: 1,
  leading: 1.8,
};
export const FONT_MIN = 0.85,
  FONT_MAX = 1.3,
  FONT_STEP = 0.05;
export const LEADING_MIN = 1.5,
  LEADING_MAX = 2.2,
  LEADING_STEP = 0.05;
export const widths = ["narrow", "medium", "wide"] as const;
export const ranges = {
  fontScale: { min: FONT_MIN, max: FONT_MAX, step: FONT_STEP },
  leading: { min: LEADING_MIN, max: LEADING_MAX, step: LEADING_STEP },
};
const rules = { defaults: DEFAULT_PREFS, widths, ranges };

// Shared by the synchronous head script and the interactive controls.
// Keep these two functions independent of module bindings.
function normalize(raw: unknown, config: typeof rules): ReadingPrefs {
  const prefs =
    raw && typeof raw === "object" ? (raw as Partial<ReadingPrefs>) : {};
  function numeric(key: keyof typeof config.ranges) {
    const value = prefs[key];
    if (typeof value !== "number" || !Number.isFinite(value))
      return config.defaults[key];
    const { min, max, step } = config.ranges[key];
    const bounded = Math.min(max, Math.max(min, value));
    return Number((min + Math.round((bounded - min) / step) * step).toFixed(2));
  }
  return {
    width:
      prefs.width && config.widths.includes(prefs.width)
        ? prefs.width
        : config.defaults.width,
    fontScale: numeric("fontScale"),
    leading: numeric("leading"),
  };
}
export function applyPrefs(prefs: ReadingPrefs) {
  const root = document.documentElement;
  root.dataset.width = prefs.width;
  root.style.setProperty("--font-scale", String(prefs.fontScale));
  root.style.setProperty("--reading-leading", String(prefs.leading));
}
export const clampPrefs = (raw: unknown) => normalize(raw, rules);
export const serializePrefs = (prefs: ReadingPrefs) =>
  JSON.stringify(clampPrefs(prefs));

// Inline only trusted build-time code and constants. Storage is read in the browser.
export function preferenceScript() {
  return `(() => {
    let stored;
    try { stored = JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)})); } catch {}
    const prefs = (${normalize})(stored, ${JSON.stringify(rules)});
    (${applyPrefs})(prefs);
  })();`;
}
