export type PresetWidth = "narrow" | "medium" | "wide" | "full";
export type WidthMode = PresetWidth | "custom";
export interface ReadingPrefs {
  width: WidthMode;
  measure: number;
  fontScale: number;
  leading: number;
}
export const STORAGE_KEY = "reading-prefs";
export const MEASURE_MIN = 560;
export const MEASURE_MAX = 1080;
export const MEASURE_STEP = 20;
export const DEFAULT_PREFS: ReadingPrefs = {
  width: "medium",
  measure: 740,
  fontScale: 1,
  leading: 1.8,
};
export const FONT_MIN = 0.85,
  FONT_MAX = 1.3,
  FONT_STEP = 0.05;
export const LEADING_MIN = 1.5,
  LEADING_MAX = 2.2,
  LEADING_STEP = 0.05;
export const widths = ["narrow", "medium", "wide", "full"] as const;
export const presetMeasure: Record<PresetWidth, number> = {
  narrow: 620,
  medium: 740,
  wide: 900,
  full: 1080,
};
export const ranges = {
  measure: { min: MEASURE_MIN, max: MEASURE_MAX, step: MEASURE_STEP },
  fontScale: { min: FONT_MIN, max: FONT_MAX, step: FONT_STEP },
  leading: { min: LEADING_MIN, max: LEADING_MAX, step: LEADING_STEP },
};
const rules = { defaults: DEFAULT_PREFS, widths, ranges, presetMeasure };

// Shared by the synchronous head script and the interactive controls.
// Keep normalize and applyPrefs free of module-scope references so they can be
// serialized directly into the pre-paint inline script.
function normalize(raw: unknown, config: typeof rules): ReadingPrefs {
  const prefs =
    raw && typeof raw === "object" ? (raw as Partial<ReadingPrefs>) : {};
  function numeric(
    key: "fontScale" | "leading",
    range: { min: number; max: number; step: number },
  ) {
    const value = prefs[key];
    if (typeof value !== "number" || !Number.isFinite(value))
      return config.defaults[key];
    const bounded = Math.min(range.max, Math.max(range.min, value));
    return Number(
      (range.min + Math.round((bounded - range.min) / range.step) * range.step).toFixed(
        2,
      ),
    );
  }
  const validPreset = prefs.width && config.widths.includes(prefs.width as PresetWidth)
    ? (prefs.width as PresetWidth)
    : undefined;
  let measure: number;
  if (typeof prefs.measure === "number" && Number.isFinite(prefs.measure)) {
    const { min, max, step } = config.ranges.measure;
    const bounded = Math.min(max, Math.max(min, prefs.measure));
    measure = min + Math.round((bounded - min) / step) * step;
  } else if (validPreset) {
    measure = config.presetMeasure[validPreset];
  } else {
    measure = config.defaults.measure;
  }
  // Width mode and measure never disagree: off-preset measures are "custom",
  // and exact preset measures always adopt their preset identity.
  let width: WidthMode = "custom";
  for (const key of config.widths) {
    if (config.presetMeasure[key as PresetWidth] === measure) {
      width = key as PresetWidth;
      break;
    }
  }
  return {
    width,
    measure,
    fontScale: numeric("fontScale", config.ranges.fontScale),
    leading: numeric("leading", config.ranges.leading),
  };
}
export function applyPrefs(prefs: ReadingPrefs) {
  const root = document.documentElement;
  root.dataset.width = prefs.width;
  root.style.setProperty("--font-scale", String(prefs.fontScale));
  root.style.setProperty("--reading-leading", String(prefs.leading));
  root.style.setProperty("--reader-width", prefs.measure + "px");
  root.style.setProperty("--reader-measure", prefs.measure + "px");
  root.style.setProperty("--wrap-max", prefs.measure + 360 + "px");
  root.style.setProperty("--narrow-max", Math.min(1160, prefs.measure + 40) + "px");
}
export const clampPrefs = (raw: unknown) => normalize(raw, rules);
export const serializePrefs = (prefs: ReadingPrefs) =>
  JSON.stringify(clampPrefs(prefs));

// Live preferences read from the applied root state so sliders and drag handles
// merge against what is on screen rather than a stale closure.
export function currentPrefs(): ReadingPrefs {
  const root = document.documentElement;
  const measure = parseFloat(root.style.getPropertyValue("--reader-width"));
  return clampPrefs({
    width: root.dataset.width,
    measure: Number.isFinite(measure) ? measure : undefined,
    fontScale: parseFloat(root.style.getPropertyValue("--font-scale")),
    leading: parseFloat(root.style.getPropertyValue("--reading-leading")),
  });
}

export function presetForMeasure(
  measure: number,
): PresetWidth | undefined {
  return (["narrow", "medium", "wide", "full"] as const).find(
    (key) => presetMeasure[key] === measure,
  );
}

export function updatePrefs(
  next: Partial<ReadingPrefs>,
  persist = true,
): ReadingPrefs {
  const merged = clampPrefs({ ...currentPrefs(), ...next });
  applyPrefs(merged);
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, serializePrefs(merged));
    } catch {}
  }
  window.dispatchEvent(
    new CustomEvent<ReadingPrefs>("readingprefschange", { detail: merged }),
  );
  return merged;
}

// Inline only trusted build-time code and constants. Storage is read in the browser.
export function preferenceScript() {
  return `(() => {
    let stored;
    try { stored = JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)})); } catch {}
    const prefs = (${normalize})(stored, ${JSON.stringify(rules)});
    (${applyPrefs})(prefs);
  })();`;
}
