// Recents, favorites and preferences in localStorage. Storage that throws
// (private mode, full quota) just means nothing is remembered.
export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  // Only localStorage has these; the fake stores in tests do not.
  key?(index: number): string | null;
  readonly length?: number;
}

const RECENT = "local-tools.recent";
const FAVORITES = "local-tools.favorites";
const PREFIX = "local-tools.pref.";
const APP_PREFIX = "local-tools.";

function readList(store: KeyValue | null, key: string): string[] {
  try {
    const parsed: unknown = JSON.parse(store?.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function writeList(store: KeyValue | null, key: string, list: string[]): void {
  try {
    store?.setItem(key, JSON.stringify(list));
  } catch {
    // Not persisted; the session still works.
  }
}

export function recentTools(store: KeyValue | null): string[] {
  return readList(store, RECENT);
}

/** Move a tool to the front of the recents list. Returns the new list. */
export function rememberTool(store: KeyValue | null, id: string, limit = 6): string[] {
  const list = [id, ...readList(store, RECENT).filter((item) => item !== id)].slice(0, limit);
  writeList(store, RECENT, list);
  return list;
}

export function favoriteTools(store: KeyValue | null): string[] {
  return readList(store, FAVORITES);
}

export function toggleFavorite(store: KeyValue | null, id: string): string[] {
  const list = readList(store, FAVORITES);
  const next = list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
  writeList(store, FAVORITES, next);
  return next;
}

export function readPref(store: KeyValue | null, key: string): string | null {
  try {
    return store?.getItem(PREFIX + key) ?? null;
  } catch {
    return null;
  }
}

export function writePref(store: KeyValue | null, key: string, value: string): void {
  try {
    store?.setItem(PREFIX + key, value);
  } catch {
    // Not persisted.
  }
}

export function forgetRecents(store: KeyValue | null): void {
  try {
    store?.removeItem(RECENT);
  } catch {
    // Nothing to forget.
  }
}

export function forgetFavorites(store: KeyValue | null): void {
  try {
    store?.removeItem(FAVORITES);
  } catch {
    // Nothing to forget.
  }
}

export function forgetAll(store: KeyValue | null): void {
  forgetRecents(store);
  forgetFavorites(store);
}

/** Wipe every "local-tools." key: recents, favorites and all preferences. */
export function clearAll(store: KeyValue | null): void {
  if (!store) return;
  try {
    if (typeof store.length === "number" && typeof store.key === "function") {
      const doomed: string[] = [];
      for (let index = 0; index < store.length; index += 1) {
        const key = store.key(index);
        if (key !== null && key.startsWith(APP_PREFIX)) doomed.push(key);
      }
      for (const key of doomed) store.removeItem(key);
      return;
    }
  } catch {
    // Enumeration failed; fall through to the keys this app writes.
  }
  try {
    store.removeItem(RECENT);
    store.removeItem(FAVORITES);
    for (const pref of ["lang", "theme", "network"]) store.removeItem(PREFIX + pref);
  } catch {
    // Nothing to forget.
  }
}
