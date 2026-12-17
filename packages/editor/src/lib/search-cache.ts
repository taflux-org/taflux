import type { Adapter } from "./adapter.js";

/**
 * Answers of the search by meaning, kept so that a search sent again shows
 * at once (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-2585362).
 *
 * Where: in the memory of this browser tab only, one store per connection
 * (adapter); never in `localStorage` or `sessionStorage`, because a search
 * can itself be confidential (see preferences.ts). Gone with the tab.
 *
 * Dropped:
 * - after `maxAgeMs` (setting «Search», default one hour; 0 keeps nothing);
 * - after every write of one's own and every reload (`clearSearchCache`
 *   from `useFoundRows`);
 * - by hand in the settings («Clear now»);
 * - the oldest first, past `SEARCH_CACHE_SIZE` entries.
 *
 * What others change in the meantime is not seen before one of these.
 */

export const SEARCH_CACHE_SIZE = 20;

interface Entry<T> {
  value: T;
  at: number;
}

const stores = new WeakMap<Adapter, Map<string, Entry<unknown>>>();

function storeOf(adapter: Adapter): Map<string, Entry<unknown>> {
  let s = stores.get(adapter);
  if (!s) {
    s = new Map();
    stores.set(adapter, s);
  }
  return s;
}

/** The kept answer for `key`, if it is younger than `maxAgeMs`. */
export function cachedSearch<T>(
  adapter: Adapter,
  key: string,
  maxAgeMs: number,
  now: number = Date.now(),
): T | undefined {
  const store = storeOf(adapter);
  const e = store.get(key);
  if (!e) return undefined;
  if (maxAgeMs <= 0 || now - e.at > maxAgeMs) {
    store.delete(key);
    return undefined;
  }
  return e.value as T;
}

/** Keeps `value` for `key`; nothing is kept while the cache is off. */
export function keepSearch<T>(
  adapter: Adapter,
  key: string,
  value: T,
  maxAgeMs: number,
  now: number = Date.now(),
): void {
  if (maxAgeMs <= 0) return;
  const store = storeOf(adapter);
  store.delete(key);
  store.set(key, { value, at: now });
  while (store.size > SEARCH_CACHE_SIZE) {
    store.delete(store.keys().next().value as string);
  }
}

/** Drops every kept answer of this connection; returns how many there were. */
export function clearSearchCache(adapter: Adapter): number {
  const store = storeOf(adapter);
  const n = store.size;
  store.clear();
  return n;
}

/** How many answers are kept now (for the settings). */
export function searchCacheSize(adapter: Adapter): number {
  return storeOf(adapter).size;
}
