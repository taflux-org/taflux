import { type Context, VIEWS } from "./query.js";

/**
 * Addresses of the editor's pages (entwurf-seitenmodell.md §2, §3).
 *
 * Pure functions only: parsing and building the hash, and the history rules
 * of §3.1. The hook that talks to `window.history` is `use-route.ts`; keeping
 * the rules here means they are tested as a table, not through a browser.
 *
 * Hash routes, not paths: the part after `#` never reaches the server, so it
 * is in no server or proxy log, and the editor needs no server configuration
 * for sub-paths.
 *
 * What is NOT in a route, on purpose: the search text, filter tokens and file
 * paths. A search can itself be confidential («Kündigung Müller»), and a URL
 * ends up in the browser history, its sync and bookmarks. Those travel in
 * `history.state` (see `NavState`). A route only ever carries a page, a
 * context and an opaque section id.
 */

export type Route =
  | { page: "start" }
  | { page: "list"; ctx: Context }
  | { page: "note"; sectionId: string }
  | { page: "quarantine" }
  | { page: "unaddressed" };

/**
 * Copy of `isSectionId` from `@taflux/knowledge-store` (ids.ts): a value
 * import from there would pull node-only modules into the browser bundle
 * (as with `RESET_PHRASE`). A test keeps both in agreement.
 *
 * Checked, not trusted: a hash is typed by anyone. Without the check a
 * crafted `#/note/<anything>` would be carried into lookups and shown in the
 * «unknown section» message verbatim.
 */
export function isSectionIdLike(s: string): boolean {
  return /^sec-[0-9a-f]{4,}$/.test(s);
}

function isContext(s: string): s is Context {
  return (VIEWS as readonly string[]).includes(s);
}

/**
 * The route of a `location.hash`, or null if it names no page.
 *
 * An empty hash is the start page: that is what the bare editor URL shows.
 * Anything malformed is null rather than a guess, so the caller decides
 * (it falls back to the start page) instead of this function opening a page
 * nobody named.
 */
export function parseRoute(hash: string): Route | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (raw === "" || raw === "/") return { page: "start" };
  const parts = raw.split("/");
  // Always a leading slash: `#/list/all`, never `#list/all`.
  if (parts[0] !== "") return null;
  const [, page, arg, ...rest] = parts;
  if (rest.length > 0) return null;
  switch (page) {
    case "list":
      return arg !== undefined && isContext(arg) ? { page: "list", ctx: arg } : null;
    case "note":
      return arg !== undefined && isSectionIdLike(arg) ? { page: "note", sectionId: arg } : null;
    case "quarantine":
    case "unaddressed":
      return arg === undefined ? { page } : null;
    default:
      return null;
  }
}

/** The hash of a route, with the leading `#`. Inverse of `parseRoute`. */
export function routeHash(route: Route): string {
  switch (route.page) {
    case "start":
      return "#/";
    case "list":
      return `#/list/${route.ctx}`;
    case "note":
      return `#/note/${route.sectionId}`;
    case "quarantine":
      return "#/quarantine";
    case "unaddressed":
      return "#/unaddressed";
  }
}

/**
 * Why the page changes. The history rule depends on the intent, not only on
 * the two routes: «open a hit» and «take another section» can both go from a
 * note to a note, and only the first is a step Back should return to.
 */
export type NavIntent =
  /** Start → results: a search sent, a context chosen on the start page. */
  | "open-results"
  /** Another search sent on the results page, or a filter taken away (ADR 0109). Typing alone names no intent. */
  | "refine"
  /** A bundle or folder found in the explorer (ADR 0109). */
  | "find-folder"
  /**
   * Another context on the results page. Not in §3.1 as written: push. Another
   * context is another list one chose to go to,
   * so Back returns to the previous list rather than to the start.
   */
  | "switch-context"
  /** A hit, a waiting entry, a recently reviewed section, a settings link. */
  | "open-hit"
  /** Another section of the same note taken into work or scrolled to. */
  | "focus-section"
  /** A relation («related») followed. */
  | "follow-edge"
  /** Review: «Confirm» → next entry, ← / →. */
  | "review-step"
  /** A new section created and opened. */
  | "create-section"
  /** The brand button: back to the start page. */
  | "home"
  /** A quarantine entry or an unaddressed file opened. */
  | "open-entry"
  /** Something that only corrects the current entry (a receipt resolved). */
  | "settle";

export type HistoryMode = "push" | "replace";

/**
 * §3.1 as a function. The principle: Back leads to where one decided to go,
 * not through every movement within a page.
 *
 * `sameNote` tells the relation cases apart: following a relation into the
 * same note is a movement within the page (replace), into another note a
 * change of page (push). (Until step 7 it also softened «open-hit» while the
 * list stood beside the note; that layout is gone.)
 */
export function historyMode(intent: NavIntent, from: Route, to: Route, sameNote = false): HistoryMode {
  switch (intent) {
    // The page is the same, what it shows is not: the caller names these
    // only when the text or the folder is another one.
    case "refine":
    case "find-folder":
      return "push";
    case "focus-section":
    case "review-step":
    case "create-section":
    case "settle":
      return "replace";
    case "follow-edge":
      return sameNote ? "replace" : "push";
    case "open-hit":
    case "open-results":
    case "switch-context":
    case "open-entry":
    case "home":
      // Choosing what is already shown adds no step to go back through.
      return routeHash(from) === routeHash(to) ? "replace" : "push";
  }
}
