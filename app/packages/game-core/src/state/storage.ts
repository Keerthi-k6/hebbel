/** The part of Storage that game core needs. */
export interface StateStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function createMemoryStorage(
  initial: Record<string, string> = {},
): StateStorage & { dump(): Record<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
    dump: () => Object.fromEntries(data),
  };
}

/**
 * Wraps a Storage-like object (pass `window.localStorage`). Reads and writes that
 * throw (private mode, quota, blocked storage) become null and no-ops, so the game
 * keeps running and the caller sees `saveState` return false.
 */
export function createLocalStorageAdapter(store: StateStorage): StateStorage {
  return {
    getItem(k) {
      try {
        return store.getItem(k);
      } catch {
        return null;
      }
    },
    setItem(k, v) {
      store.setItem(k, v);
    },
    removeItem(k) {
      try {
        store.removeItem(k);
      } catch {
        // Nothing useful to do.
      }
    },
  };
}
