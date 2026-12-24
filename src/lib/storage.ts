type StoreKey = `sz:${string}:v1`;
type Sanitize<T> = (value: unknown) => T | undefined;
const MAX_LENGTH = 65_536;
type Snapshot = { raw: string; persisted: boolean };
const memory = new Map<StoreKey, Snapshot>();

export function validPostId(id: unknown): id is string {
  return typeof id === "string" && id.length <= 160 && /^[a-z0-9]+(?:[/-][a-z0-9]+)*$/.test(id);
}

export function validSeriesId(id: unknown): id is string {
  return typeof id === "string" && id.length <= 160 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id);
}

// Also serialized for the synchronous head script. Keep this self-contained.
function readJSON(key: string, limit: number, fallback?: Snapshot): unknown {
  let raw: string | null | undefined = fallback?.raw;
  if (!fallback || fallback.persisted) {
    try {
      raw = localStorage.getItem(key);
    } catch {}
  }
  if (raw == null || raw.length > limit) return undefined;
  try {
    return JSON.parse(raw);
  } catch {}
  return undefined;
}

export function prepaintRead(key: StoreKey) {
  return `(${readJSON})(${JSON.stringify(key)}, ${MAX_LENGTH})`;
}

function notify(key: string | null) {
  window.dispatchEvent(new CustomEvent("sz:store-change", { detail: { key } }));
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", ({ key }) => {
    if (key === null) memory.clear();
    else if (/^sz:[a-z0-9-]+:v1$/.test(key)) memory.delete(key as StoreKey);
    else return;
    notify(key);
  });
}

// Each store reconstructs a fresh, bounded value on both read and write.
// Keep serialized values so callers can never mutate the in-memory fallback.
export function createStore<T>(key: StoreKey, sanitize: Sanitize<T>) {
  return {
    read() {
      return sanitize(readJSON(key, MAX_LENGTH, memory.get(key)));
    },
    write(value: T) {
      const clean = sanitize(value);
      if (clean === undefined) return;
      const raw = JSON.stringify(clean);
      if (raw.length > MAX_LENGTH) return;
      // A failed write takes precedence over stale disk data. A successful
      // write is also available if a later getItem is denied.
      const snapshot = { raw, persisted: false };
      try {
        localStorage.setItem(key, raw);
        snapshot.persisted = true;
      } catch {}
      memory.set(key, snapshot);
      notify(key);
    },
  };
}
