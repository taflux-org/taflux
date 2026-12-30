import { isLocale, type Locale } from "./i18n.js";

/**
 * Per-browser preferences kept in `localStorage` (concept A6): interface
 * language, the canonical-values switch, and how long answers of the search
 * by meaning are kept.
 *
 * Recent searches are NOT among them: they live in
 * `sessionStorage` and end with the tab. A search can itself be confidential
 * («Kündigung Müller»), and on a shared computer it must not outlast the
 * session (entwurf-seitenmodell.md §3.3; the same reason keeps search text
 * out of URLs and window titles). A list an older editor left in
 * `localStorage` is removed.
 *
 * Every access is guarded: storage may be unavailable, and a preference must
 * never stop the editor from opening.
 */

const STORAGE_KEYS = {
  locale: "taflux.locale",
  showCanonical: "taflux.canon",
  recentSearches: "taflux.recent",
  searchCacheMinutes: "taflux.searchCacheMinutes",
  explorerView: "taflux.explorerView",
  explorerPinned: "taflux.explorerPinned",
  listDetail: "taflux.listDetail",
} as const;

const MAX_RECENT_SEARCHES = 8;

function read(key: string): string | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // A preference that cannot be saved is simply not remembered.
  }
}

function readSession(key: string): string | null {
  try {
    if (typeof window === "undefined") return null;
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Not remembered for this tab either; the search itself still works.
  }
}

/**
 * An unknown stored value reads as "nothing stored", so the app falls back to
 * its default. Cast unchecked, a value from a newer or hand-edited browser
 * (`fr-FR`) would make `makeI18n` throw on the first render.
 */
export function loadLocale(): Locale | null {
  const stored = read(STORAGE_KEYS.locale);
  return isLocale(stored) ? stored : null;
}

export function saveLocale(locale: Locale): void {
  write(STORAGE_KEYS.locale, locale);
}

/** How the explorer shows folders: all as a tree, or one at a time as a list. */
export type ExplorerView = "tree" | "list";

export function loadExplorerView(): ExplorerView {
  return read(STORAGE_KEYS.explorerView) === "list" ? "list" : "tree";
}

export function saveExplorerView(view: ExplorerView): void {
  write(STORAGE_KEYS.explorerView, view);
}

/** Whether the explorer stands beside the list where there is room (ADR 0107). */
export function loadExplorerPinned(): boolean {
  return read(STORAGE_KEYS.explorerPinned) === "1";
}

export function saveExplorerPinned(pinned: boolean): void {
  write(STORAGE_KEYS.explorerPinned, pinned ? "1" : "0");
}

/**
 * How much the list of results shows (ADR 0105): S the titles and warnings,
 * M also where a note lies and who reads it, L also the beginning of the text.
 */
export const LIST_DETAILS = ["s", "m", "l"] as const;
export type ListDetail = (typeof LIST_DETAILS)[number];

export function loadListDetail(): ListDetail {
  const stored = read(STORAGE_KEYS.listDetail);
  return LIST_DETAILS.find((d) => d === stored) ?? "m";
}

export function saveListDetail(detail: ListDetail): void {
  write(STORAGE_KEYS.listDetail, detail);
}

export function loadShowCanonical(): boolean {
  return read(STORAGE_KEYS.showCanonical) === "1";
}

export function saveShowCanonical(showCanonical: boolean): void {
  write(STORAGE_KEYS.showCanonical, showCanonical ? "1" : "0");
}

/**
 * How long an answer of the search by meaning is kept (search-cache.ts), in
 * minutes; 0 keeps nothing. Only the duration is stored, never a search.
 */
export const DEFAULT_SEARCH_CACHE_MINUTES = 60;
export const MAX_SEARCH_CACHE_MINUTES = 1440;

export function loadSearchCacheMinutes(): number {
  const stored = read(STORAGE_KEYS.searchCacheMinutes);
  if (stored === null || !/^\d+$/.test(stored)) return DEFAULT_SEARCH_CACHE_MINUTES;
  return Math.min(Number(stored), MAX_SEARCH_CACHE_MINUTES);
}

export function saveSearchCacheMinutes(minutes: number): void {
  const m = Math.max(0, Math.min(Math.floor(minutes), MAX_SEARCH_CACHE_MINUTES));
  write(STORAGE_KEYS.searchCacheMinutes, String(m));
}

export function loadRecentSearches(): string[] {
  // The lasting copy of an older editor: dropped, not taken over. Taking it
  // over would carry old searches into the session they were meant to end
  // before.
  try {
    window.localStorage.removeItem(STORAGE_KEYS.recentSearches);
  } catch {
    // Unreadable storage holds nothing to remove that we could reach.
  }
  try {
    const parsed = JSON.parse(readSession(STORAGE_KEYS.recentSearches) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Moves `search` to the front of `recent`, saves and returns the new list. */
export function addRecentSearch(recent: string[], search: string): string[] {
  const next = [search, ...recent.filter((r) => r !== search)].slice(0, MAX_RECENT_SEARCHES);
  writeSession(STORAGE_KEYS.recentSearches, JSON.stringify(next));
  return next;
}
