import { createStore, prepaintRead } from "./storage";

export type LayoutScope = "home" | "articles" | "topics" | "series" | "archive" | "about" | "reader";
export type PresetWidth = "narrow" | "medium" | "wide" | "full";
export type FixedPresetWidth = Exclude<PresetWidth, "full">;
export type WidthMode = PresetWidth | "custom";
export interface LayoutWidthPref { width: WidthMode; measure: number }
export interface UserPrefs {
  version: 1;
  fontScale: number;
  leading: number;
  layouts: Record<LayoutScope, LayoutWidthPref>;
}
export type ReadingPrefs = LayoutWidthPref & { fontScale: number; leading: number; scope: LayoutScope };
export const STORAGE_KEY = "sz:user-prefs:v1" as const;
export const LEGACY_STORAGE_KEY = "reading-prefs";
export const FONT_MIN = 0.85, FONT_MAX = 1.3, FONT_STEP = 0.05;
export const LEADING_MIN = 1.5, LEADING_MAX = 2.2, LEADING_STEP = 0.05;
export const widths = ["narrow", "medium", "wide", "full"] as const;
export const SCOPES: LayoutScope[] = ["home", "articles", "topics", "series", "archive", "about", "reader"];
export const SCOPE_CONFIGS: Record<LayoutScope, { min: number; max: number; step: number; narrow: number; medium: number; wide: number }> = {
  home: { min: 720, max: 1600, step: 20, narrow: 960, medium: 1240, wide: 1480 },
  articles: { min: 620, max: 1600, step: 20, narrow: 760, medium: 980, wide: 1240 },
  topics: { min: 620, max: 1600, step: 20, narrow: 760, medium: 1040, wide: 1280 },
  series: { min: 620, max: 1600, step: 20, narrow: 760, medium: 1040, wide: 1280 },
  archive: { min: 560, max: 1400, step: 20, narrow: 680, medium: 880, wide: 1120 },
  about: { min: 560, max: 1280, step: 20, narrow: 640, medium: 780, wide: 980 },
  reader: { min: 560, max: 1080, step: 20, narrow: 620, medium: 740, wide: 900 },
};
export const DEFAULT_PREFS: ReadingPrefs = { scope: "reader", width: "medium", measure: 740, fontScale: 1, leading: 1.8 };
export const ranges = { measure: { min: SCOPE_CONFIGS.reader.min, max: SCOPE_CONFIGS.reader.max, step: SCOPE_CONFIGS.reader.step }, fontScale: { min: FONT_MIN, max: FONT_MAX, step: FONT_STEP }, leading: { min: LEADING_MIN, max: LEADING_MAX, step: LEADING_STEP } };

function roundTo(value: number, min: number, max: number, step: number) {
  const bounded = Math.min(max, Math.max(min, value));
  return Number((min + Math.round((bounded - min) / step) * step).toFixed(2));
}
function defaultLayout(scope: LayoutScope): LayoutWidthPref {
  const c = SCOPE_CONFIGS[scope];
  return { width: "medium", measure: c.medium };
}
function validScope(value: unknown): value is LayoutScope { return typeof value === "string" && SCOPES.includes(value as LayoutScope); }
export function normalizeLayout(raw: unknown, scope: LayoutScope): LayoutWidthPref {
  const c = SCOPE_CONFIGS[scope];
  const value = raw && typeof raw === "object" ? raw as Partial<LayoutWidthPref> : {};
  const requested = value.width;
  // Full prefers the scope maximum; rendering fills whatever space is
  // available, so the stored measure is always the preferred ceiling.
  if (requested === "full") return { width: "full", measure: c.max };
  if (requested === "narrow" || requested === "medium" || requested === "wide") {
    return { width: requested, measure: c[requested] };
  }
  const numeric = typeof value.measure === "number" && Number.isFinite(value.measure) ? roundTo(value.measure, c.min, c.max, c.step) : c.medium;
  const measure = numeric;
  const preset = (widths.slice(0, 3) as FixedPresetWidth[]).find((key) => c[key] === measure);
  return { width: preset ?? "custom", measure };
}
export function normalizePrefs(raw: unknown): UserPrefs {
  const source = raw && typeof raw === "object" ? raw as Partial<UserPrefs> : {};
  const layouts = {} as Record<LayoutScope, LayoutWidthPref>;
  for (const scope of SCOPES) layouts[scope] = normalizeLayout(source.layouts?.[scope], scope);
  const fontScale = typeof source.fontScale === "number" && Number.isFinite(source.fontScale) ? roundTo(source.fontScale, FONT_MIN, FONT_MAX, FONT_STEP) : 1;
  const leading = typeof source.leading === "number" && Number.isFinite(source.leading) ? roundTo(source.leading, LEADING_MIN, LEADING_MAX, LEADING_STEP) : 1.8;
  return { version: 1, fontScale, leading, layouts };
}
function migrateLegacy(raw: unknown): UserPrefs | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const legacy = raw as Record<string, unknown>;
  const base = normalizePrefs({ fontScale: legacy.fontScale, leading: legacy.leading });
  if (typeof legacy.width === "string" || typeof legacy.measure === "number") {
    base.layouts.reader = normalizeLayout({ width: legacy.width, measure: legacy.measure }, "reader");
  }
  return base;
}
const store = createStore<UserPrefs>(STORAGE_KEY, (value) => {
  if (!value || typeof value !== "object") return undefined;
  return normalizePrefs(value);
});
function persistMigrated(migrated: UserPrefs) {
  try {
    const raw = JSON.stringify(migrated);
    localStorage.setItem(STORAGE_KEY, raw);
    // Retire the legacy key only once the new key is confirmed on disk.
    if (localStorage.getItem(STORAGE_KEY) === raw) localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {}
}
function readLegacy() {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return undefined;
    const migrated = migrateLegacy(JSON.parse(raw));
    if (migrated) persistMigrated(migrated);
    return migrated;
  } catch { return undefined; }
}
let livePrefs: UserPrefs | undefined;
if (typeof window !== "undefined") {
  window.addEventListener("sz:store-change", (event) => {
    const key = (event as CustomEvent<{ key: string | null }>).detail?.key;
    if (key === null || key === STORAGE_KEY) livePrefs = undefined;
  });
}
function draftPrefs(prefs: UserPrefs) {
  livePrefs = normalizePrefs(prefs);
  return livePrefs;
}
export function readUserPrefs(): UserPrefs { return livePrefs ?? store.read() ?? readLegacy() ?? normalizePrefs(undefined); }
export function currentScope(): LayoutScope { const value = document.documentElement.dataset.layoutScope; return validScope(value) ? value : "reader"; }
export function currentUserPrefs() { return readUserPrefs(); }
export function currentLayoutPref(scope: LayoutScope = currentScope()) { return readUserPrefs().layouts[scope]; }
export function effectiveMeasure(scope: LayoutScope = currentScope()) {
  const pref = currentLayoutPref(scope);
  const main = document.querySelector<HTMLElement>(`main[data-layout-scope="${scope}"]`);
  if (!main) return pref.measure;
  const measured = scope === "reader"
    ? main.querySelector<HTMLElement>(".reader article")?.getBoundingClientRect().width
    : main.getBoundingClientRect().width;
  if (pref.width === "full") return Math.round(measured || pref.measure);
  return Math.round(Math.min(pref.measure, measured || pref.measure));
}
export function applyPrefs(prefs: UserPrefs, scope: LayoutScope = currentScope()) {
  const root = document.documentElement;
  const layout = prefs.layouts[scope] ?? defaultLayout(scope);
  root.dataset.width = layout.width;
  root.style.setProperty("--font-scale", String(prefs.fontScale));
  root.style.setProperty("--reading-leading", String(prefs.leading));
  root.style.setProperty("--page-measure", layout.measure + "px");
  root.style.setProperty("--reader-width", layout.measure + "px");
  root.style.setProperty("--reader-measure", layout.measure + "px");
}
export function dispatchPrefs(prefs: UserPrefs, scope: LayoutScope = currentScope()) {
  const layout = prefs.layouts[scope];
  window.dispatchEvent(new CustomEvent("readingprefschange", { detail: { prefs, scope, layout, effectiveMeasure: effectiveMeasure(scope) } }));
}
export function updateLayoutPref(scope: LayoutScope, next: Partial<LayoutWidthPref>, persist = true) {
  const prefs = normalizePrefs(readUserPrefs());
  const current = prefs.layouts[scope];
  // A measure-only update always decouples from the preset: the slider,
  // steppers and drag handles own the exact number, while a preset name is
  // re-derived only when the measure lands exactly on a preset value.
  const source = next.measure !== undefined && next.width === undefined
    ? { ...current, width: "custom" as const, ...next }
    : { ...current, ...next };
  prefs.layouts[scope] = normalizeLayout(source, scope);
  draftPrefs(prefs);
  if (scope === currentScope()) applyPrefs(prefs, scope);
  if (persist) store.write(prefs);
  dispatchPrefs(prefs, scope);
  return prefs.layouts[scope];
}
export function updateGlobalPref(next: Partial<Pick<UserPrefs, "fontScale" | "leading">>, persist = true) {
  const prefs = normalizePrefs(readUserPrefs());
  if (typeof next.fontScale === "number") prefs.fontScale = roundTo(next.fontScale, FONT_MIN, FONT_MAX, FONT_STEP);
  if (typeof next.leading === "number") prefs.leading = roundTo(next.leading, LEADING_MIN, LEADING_MAX, LEADING_STEP);
  draftPrefs(prefs);
  applyPrefs(prefs);
  if (persist) store.write(prefs);
  dispatchPrefs(prefs);
  return prefs;
}
export function resetScopePref(scope: LayoutScope, persist = true) { return updateLayoutPref(scope, defaultLayout(scope), persist); }
export function resetAllPrefs(persist = true) {
  const prefs = normalizePrefs(undefined);
  draftPrefs(prefs);
  applyPrefs(prefs);
  if (persist) store.write(prefs);
  dispatchPrefs(prefs);
  return prefs;
}
export function currentPrefs(): ReadingPrefs {
  const prefs = readUserPrefs(), scope = currentScope(), layout = prefs.layouts[scope];
  return { ...layout, fontScale: prefs.fontScale, leading: prefs.leading, scope };
}
export function clampPrefs(raw: unknown): ReadingPrefs {
  const scope: LayoutScope = validScope((raw as any)?.scope) ? (raw as any).scope : currentScope();
  const p = normalizePrefs({ fontScale: (raw as any)?.fontScale, leading: (raw as any)?.leading, layouts: { [scope]: raw } });
  return { ...p.layouts[scope], fontScale: p.fontScale, leading: p.leading, scope };
}
export function updatePrefs(next: Partial<ReadingPrefs>, persist = true) {
  const prefs = normalizePrefs(readUserPrefs());
  const scope = next.scope ?? currentScope();
  if (typeof next.fontScale === "number") prefs.fontScale = roundTo(next.fontScale, FONT_MIN, FONT_MAX, FONT_STEP);
  if (typeof next.leading === "number") prefs.leading = roundTo(next.leading, LEADING_MIN, LEADING_MAX, LEADING_STEP);
  const current = prefs.layouts[scope];
  const source = next.measure !== undefined && next.width === undefined
    ? { ...current, width: "custom" as const, ...next }
    : { ...current, ...next };
  prefs.layouts[scope] = normalizeLayout(source, scope);
  draftPrefs(prefs);
  applyPrefs(prefs, scope);
  if (persist) store.write(prefs);
  dispatchPrefs(prefs, scope);
  return prefs.layouts[scope];
}
export function presetForMeasure(measure: number, scope: LayoutScope = currentScope()): FixedPresetWidth | undefined {
  const c = SCOPE_CONFIGS[scope]; return (["narrow", "medium", "wide"] as FixedPresetWidth[]).find((key) => c[key] === measure);
}

export function preferenceScript() {
  const config = { SCOPES, SCOPE_CONFIGS, FONT_MIN, FONT_MAX, FONT_STEP, LEADING_MIN, LEADING_MAX, LEADING_STEP, STORAGE_KEY, LEGACY_STORAGE_KEY };
  return `(() => { const C=${JSON.stringify(config)}; const root=document.documentElement; const round=(v,min,max,step)=>Number((min+Math.round((Math.min(max,Math.max(min,v))-min)/step)*step).toFixed(2)); const norm=(raw,scope)=>{const c=C.SCOPE_CONFIGS[scope],v=raw&&typeof raw==='object'?raw:{}; if(v.width==='full')return{width:'full',measure:c.max}; const fixed=v.width==='narrow'||v.width==='medium'||v.width==='wide'?v.width:null; const m=fixed?c[fixed]:(typeof v.measure==='number'&&Number.isFinite(v.measure)?round(v.measure,c.min,c.max,c.step):c.medium); return {width:fixed||['narrow','medium','wide'].find(k=>c[k]===m)||'custom',measure:m};}; const clean=(raw)=>{const s=raw&&typeof raw==='object'?raw:{},ls={}; C.SCOPES.forEach(k=>ls[k]=norm(s.layouts&&s.layouts[k],k)); const fs=typeof s.fontScale==='number'&&Number.isFinite(s.fontScale)?round(s.fontScale,C.FONT_MIN,C.FONT_MAX,C.FONT_STEP):1,le=typeof s.leading==='number'&&Number.isFinite(s.leading)?round(s.leading,C.LEADING_MIN,C.LEADING_MAX,C.LEADING_STEP):1.8; return {version:1,fontScale:fs,leading:le,layouts:ls};}; let raw=${prepaintRead(STORAGE_KEY)}; let prefs=clean(raw); if (!raw || typeof raw!=='object') {try {const legacy=JSON.parse(localStorage.getItem(C.LEGACY_STORAGE_KEY)); if(legacy&&typeof legacy==='object'){prefs=clean({fontScale:legacy.fontScale,leading:legacy.leading,layouts:{reader:{width:typeof legacy.width==='string'?legacy.width:undefined,measure:legacy.measure}}}); try {const out=JSON.stringify(prefs); localStorage.setItem(C.STORAGE_KEY,out); if(localStorage.getItem(C.STORAGE_KEY)===out) localStorage.removeItem(C.LEGACY_STORAGE_KEY);} catch {}}} catch {}} const scope=C.SCOPES.includes(root.dataset.layoutScope)?root.dataset.layoutScope:'reader',layout=prefs.layouts[scope]; root.dataset.width=layout.width; root.style.setProperty('--font-scale',prefs.fontScale); root.style.setProperty('--reading-leading',prefs.leading); root.style.setProperty('--page-measure',layout.measure+'px'); root.style.setProperty('--reader-measure',layout.measure+'px'); root.style.setProperty('--reader-width',layout.measure+'px'); })();`;
}
