import { createStore, validPostId } from "./storage";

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

interface ReadingPosition {
  ratio: number;
  position: number;
  updatedAt: number;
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
      const { ratio, position, updatedAt } = entry;
      if (validNumber(ratio) && ratio <= 1 && validNumber(position) && validNumber(updatedAt))
        entries.push([id, { ratio, position, updatedAt }]);
    }
    entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    return Object.fromEntries(entries.slice(0, 50));
  },
);

export function readPosition(id: string): ReadingPosition | undefined {
  const current = positions.read();
  if (current && validPostId(id) && Object.hasOwn(current, id)) return current[id];
}

export function savePosition(id: string, ratio: number, position: number) {
  if (!validPostId(id) || !validNumber(ratio) || ratio > 1 || !validNumber(position)) return;
  const current = positions.read() ?? {};
  delete current[id];
  positions.write({ [id]: { ratio, position, updatedAt: Date.now() }, ...current });
}

export function clearPosition(id: string) {
  const current = positions.read();
  if (!current || !validPostId(id) || !Object.hasOwn(current, id)) return;
  delete current[id];
  positions.write(current);
}
