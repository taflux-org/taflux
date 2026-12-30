/**
 * What a history entry needs on top of `history.state` when the tab is
 * reloaded (entwurf-seitenmodell.md §3.3): today the scroll position of the
 * result list. Kept per entry under `taflux.nav.<entryKey>`.
 *
 * `sessionStorage`, never `localStorage` or a cookie: both outlive the
 * session, and a cookie also goes to the server. What someone looked for
 * should not stay on a shared computer once the session is over. With the
 * identity binding (milestone 5) signing in and out clears the prefix
 * explicitly (`clearNavRecords`); until then the record ends with the tab.
 *
 * Every access is guarded: storage can be disabled or full, and a lost
 * scroll position is no reason for the editor to fail.
 */

export const NAV_PREFIX = "taflux.nav.";

export interface NavRecord {
  listScroll?: number;
}

export function loadNavRecord(key: string): NavRecord {
  try {
    const raw = window.sessionStorage.getItem(NAV_PREFIX + key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null) return {};
    const scroll = (parsed as Record<string, unknown>).listScroll;
    return typeof scroll === "number" && Number.isFinite(scroll) && scroll >= 0 ? { listScroll: scroll } : {};
  } catch {
    return {};
  }
}

export function saveNavRecord(key: string, record: NavRecord): void {
  try {
    window.sessionStorage.setItem(NAV_PREFIX + key, JSON.stringify(record));
  } catch {
    // Disabled or full: the entry simply has nothing to restore.
  }
}

/** Removes every navigation record (for sign-in and sign-out, milestone 5). */
export function clearNavRecords(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k?.startsWith(NAV_PREFIX)) keys.push(k);
    }
    for (const k of keys) window.sessionStorage.removeItem(k);
  } catch {
    // Nothing readable, nothing to clear.
  }
}

/**
 * The folders open in the explorer, for the tab: with the same prefix, so
 * signing in and out clears them too. A folder's name can say something one
 * should not leave behind (ADR 0015), so not `localStorage`.
 */
const EXPLORER_KEY = `${NAV_PREFIX}explorer`;

export function loadExplorerFolders(): string[] {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(EXPLORER_KEY) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function saveExplorerFolders(paths: readonly string[]): void {
  try {
    window.sessionStorage.setItem(EXPLORER_KEY, JSON.stringify(paths));
  } catch {
    // The explorer opens closed next time.
  }
}
