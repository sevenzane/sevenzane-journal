import { createStore, validPostId, validSeriesId } from "./storage";

const ids = (limit: number) => (value: unknown) =>
  Array.isArray(value)
    ? [...new Set(value.filter(validPostId))].slice(0, limit)
    : undefined;

export const BOOKMARK_KEY = "sz:bookmarks:v1";
const recent = createStore("sz:recent:v1", ids(6));
const bookmarks = createStore(BOOKMARK_KEY, ids(200));

export function readRecent() {
  return recent.read() ?? [];
}

export function recordRecent(id: string, available?: ReadonlySet<string>) {
  if (!validPostId(id) || (available && !available.has(id))) return;
  recent.write([id, ...readRecent().filter((item) => !available || available.has(item))]);
}

export function readBookmarks() {
  return bookmarks.read() ?? [];
}

export function isBookmarked(id: string) {
  return readBookmarks().includes(id);
}

export function setBookmarks(ids: readonly string[]) {
  bookmarks.write([...ids]);
}

export function toggleBookmark(id: string) {
  if (!validPostId(id)) return false;
  const current = readBookmarks();
  const add = !current.includes(id);
  setBookmarks(add ? [id, ...current] : current.filter((item) => item !== id));
  return add;
}

export function onBookmarksChange(sync: () => void, signal: AbortSignal) {
  window.addEventListener("sz:store-change", (event) => {
    const { key } = (event as CustomEvent).detail;
    if (key === BOOKMARK_KEY || key === null) sync();
  }, { signal });
}

export const SERIES_PROGRESS_KEY = "sz:series-progress:v1";
const seriesLimit = 50;
const chapterLimit = 200;
// Match the serialized character limit enforced by storage.ts.
const progressMaxLength = 65_536;

function sanitizeProgress(
  value: unknown,
  activeSeries?: string,
  currentChapterIds?: readonly string[],
) {
  const available = currentChapterIds && new Set(currentChapterIds);
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const result: Record<string, string[]> = {};
  for (const [seriesId, completed] of Object.entries(value)) {
    if (Object.keys(result).length >= seriesLimit) break;
    if (!validSeriesId(seriesId) || !Array.isArray(completed)) continue;
    // Prune before truncation, even for an oversized list already on disk.
    const valid = completed.filter(validPostId);
    const chapters = seriesId === activeSeries && available
      ? valid.filter((id) => available.has(id))
      : valid;
    const clean = [...new Set(chapters)].slice(0, chapterLimit);
    if (clean.length) result[seriesId] = clean;
  }
  return result;
}

function progressStore(activeSeries?: string, currentChapterIds?: readonly string[]) {
  return createStore<Record<string, string[]>>(
    SERIES_PROGRESS_KEY,
    (value) => sanitizeProgress(value, activeSeries, currentChapterIds),
  );
}

function readProgress(
  activeSeries?: string,
  currentChapterIds?: readonly string[],
) {
  try {
    const raw = localStorage.getItem(SERIES_PROGRESS_KEY);
    if (raw) return sanitizeProgress(
      JSON.parse(raw),
      activeSeries,
      currentChapterIds,
    ) ?? {};
  } catch {}
  return progressStore(activeSeries, currentChapterIds).read() ?? {};
}

const seriesProgress = progressStore();

export function readSeriesProgress(seriesId: string): string[] {
  if (!validSeriesId(seriesId)) return [];
  const current = readProgress();
  const list = Object.hasOwn(current, seriesId) ? current[seriesId] : undefined;
  return Array.isArray(list) ? [...list] : [];
}

export function setChapterCompleted(
  seriesId: string,
  postId: string,
  completed: boolean,
  currentChapterIds?: readonly string[],
) {
  if (!validSeriesId(seriesId) || !validPostId(postId)) return;
  const current = readProgress(seriesId, currentChapterIds);
  const previous = Object.hasOwn(current, seriesId) ? current[seriesId] : [];
  const next = previous.filter((id) => id !== postId);
  if (completed) next.unshift(postId);

  // Trim in priority order before numeric object keys can reorder the entries.
  // A single series of 200 valid IDs (at most 160 chars each) always fits.
  const entries = Object.entries(current).filter(([key]) => key !== seriesId);
  if (next.length) entries.unshift([seriesId, next.slice(0, chapterLimit)]);
  entries.length = Math.min(entries.length, seriesLimit);
  while (JSON.stringify(Object.fromEntries(entries)).length > progressMaxLength)
    entries.pop();
  seriesProgress.write(Object.fromEntries(entries));
}

export function onSeriesProgressChange(
  sync: () => void,
  signal: AbortSignal,
) {
  window.addEventListener(
    "sz:store-change",
    (event) => {
      const { key } = (event as CustomEvent).detail;
      if (key === SERIES_PROGRESS_KEY || key === null) sync();
    },
    { signal },
  );
}

export interface ReadingPosition {
  ratio: number;
  position: number;
  updatedAt: number;
  headingId?: string;
  sectionOffset?: number;
  articleRevision?: string;
}

type ReadingAnchor = Pick<ReadingPosition, "headingId" | "sectionOffset" | "articleRevision">;

function validText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length <= limit &&
    value.trim().length > 0 && !/[\u0000-\u001f]/.test(value);
}

function validNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

const positions = createStore<Record<string, ReadingPosition>>(
  "sz:reading-positions:v1",
  (value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const entries: [string, ReadingPosition][] = [];
    for (const [id, entry] of Object.entries(value)) {
      if (!validPostId(id) || !entry || typeof entry !== "object") continue;
      const { ratio, position, updatedAt, headingId, sectionOffset, articleRevision } = entry;
      if (!validNumber(ratio) || ratio > 1 || !validNumber(position) || !validNumber(updatedAt)) continue;
      const clean: ReadingPosition = { ratio, position, updatedAt };
      if (validText(headingId, 160)) clean.headingId = headingId;
      if (validNumber(sectionOffset) && sectionOffset <= 1) clean.sectionOffset = sectionOffset;
      if (validText(articleRevision, 64)) clean.articleRevision = articleRevision;
      entries.push([id, clean]);
    }
    entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    return Object.fromEntries(entries.slice(0, 50));
  },
);

export function readPosition(id: string): ReadingPosition | undefined {
  const current = positions.read();
  if (current && validPostId(id) && Object.hasOwn(current, id)) return current[id];
}

export function savePosition(id: string, ratio: number, position: number, anchor?: ReadingAnchor) {
  if (!validPostId(id) || !validNumber(ratio) || ratio > 1 || !validNumber(position)) return;
  const current = positions.read() ?? {};
  delete current[id];
  positions.write({ [id]: { ...anchor, ratio, position, updatedAt: Date.now() }, ...current });
}

export function clearPosition(id: string) {
  const current = positions.read();
  if (!current || !validPostId(id) || !Object.hasOwn(current, id)) return;
  delete current[id];
  positions.write(current);
}
