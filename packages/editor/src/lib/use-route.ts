import { useCallback, useEffect, useRef, useState } from "react";
import type { LeaveGuard } from "./leave-guard.js";
import { type Context, VIEWS } from "./query.js";
import { historyMode, isSectionIdLike, type NavIntent, parseRoute, type Route, routeHash } from "./route.js";

/**
 * The browser history of the editor (entwurf-seitenmodell.md §3).
 *
 * The shell owns its state as before (page, context, search text, selection)
 * and hands this hook a `snapshot` of it on every render. The hook writes the
 * snapshot to the current history entry, or to a new one, and on Back/Forward
 * hands the entry's snapshot back through `apply`. The panels know nothing of
 * it (§6): they report intents, and the shell names the intent here before it
 * changes its state (`intend`).
 *
 * Without an intent a change replaces the current entry. That is the safe
 * direction: a forgotten intent costs a step Back would have had, never a
 * step through every keystroke.
 */

/** What an entry carries besides its route. Never in the URL (§2.1). */
export interface NavData {
  ctx: Context;
  /** The search text: may be confidential, so `history.state` only. */
  q: string;
  /** The open quarantine entry or unaddressed file (their list keys). */
  selQ?: string;
  /**
   * §4.3: the hit sections of this note, as found on the results page it was
   * opened from, in file order. Kept in the entry, not searched again: a save
   * that makes a hit stop matching keeps it in the bar — one is there for it.
   */
  hits?: string[];
  /** §4.4: the review or quarantine session this entry belongs to. */
  session?: NavSession;
  /**
   * The note file of a note route, as a hint. The route carries only the
   * section id; the file saves a lookup and keeps a section just created
   * (not yet in the loaded corpus) in its note.
   */
  file?: string;
  /**
   * The bundle or folder found in the explorer (ADR 0109): Back shows it
   * there again. A folder's name may be confidential, so not in the URL.
   */
  found?: string;
  /**
   * The text standing in the search field, where it is not the search the
   * page shows (`q`): for a reload of the tab. Back leaves it out, since what
   * was typed last is the search that followed.
   */
  typed?: string;
}

/**
 * Where an entry was reached from: the entry before it, as it was when it was
 * left by a push (§4.1, the «back» link). A replace keeps it — taking another
 * section or the next review entry does not change where one came from.
 * Absent for the first entry of a tab (a deep link): there is nothing to go
 * back to, and the link leads to the start page instead.
 */
export interface NavFrom {
  hash: string;
  ctx: Context;
  q: string;
  /** The note left, for «← Previous note “…”». */
  file?: string;
}

export interface NavState extends NavData {
  v: 1;
  /** Random per entry: names the entry's `sessionStorage` record (§3.3). */
  key: string;
  from?: NavFrom;
}

/**
 * §4.4: a run through the review stack or the quarantine, fixed when it was
 * opened: `items` in their order then (list keys `file#section`), `mine` what
 * the person dealt with in it. Kept in the entry, so ← → and the closing
 * message work after a reload too.
 */
export interface NavSession {
  kind: "review" | "quarantine";
  items: string[];
  mine: string[];
}

function isEntryKey(x: unknown): x is string {
  if (typeof x !== "string") return false;
  const i = x.lastIndexOf("#");
  return i > 0 && isSectionIdLike(x.slice(i + 1));
}

function readSession(raw: unknown): NavSession | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  if (r.kind !== "review" && r.kind !== "quarantine") return undefined;
  if (!Array.isArray(r.items) || !Array.isArray(r.mine)) return undefined;
  const items = r.items.filter(isEntryKey);
  if (items.length === 0) return undefined;
  return {
    kind: r.kind,
    items,
    mine: r.mine.filter(isEntryKey).filter((k) => items.includes(k)),
  };
}

/** Section ids only: anything else in a stored list is dropped, not shown. */
function readHits(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ids = raw.filter((x): x is string => typeof x === "string" && isSectionIdLike(x));
  return ids.length > 0 ? ids : undefined;
}

function readFrom(raw: unknown): NavFrom | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const f = raw as Record<string, unknown>;
  const ctx = f.ctx;
  if (
    typeof f.hash !== "string" ||
    typeof f.q !== "string" ||
    typeof ctx !== "string" ||
    !(VIEWS as readonly string[]).includes(ctx)
  ) {
    return undefined;
  }
  return {
    hash: f.hash,
    ctx: ctx as Context,
    q: f.q,
    ...(typeof f.file === "string" ? { file: f.file } : {}),
  };
}

export interface NavSnapshot {
  route: Route;
  data: NavData;
}

/**
 * `history.state` as a `NavState`, or null. Checked field by field: the state
 * of an entry may come from an older editor or from another page of the same
 * origin, and an unchecked `ctx` would select a view that does not exist.
 */
export function readNavState(raw: unknown): NavState | null {
  if (typeof raw !== "object" || raw === null) return null;
  const s = raw as Record<string, unknown>;
  if (s.v !== 1 || typeof s.key !== "string") return null;
  const ctx = s.ctx;
  if (typeof ctx !== "string" || !(VIEWS as readonly string[]).includes(ctx)) {
    return null;
  }
  if (typeof s.q !== "string") return null;
  const hits = readHits(s.hits);
  const session = readSession(s.session);
  const from = readFrom(s.from);
  return {
    v: 1,
    key: s.key,
    ctx: ctx as Context,
    q: s.q,
    ...(typeof s.selQ === "string" ? { selQ: s.selQ } : {}),
    ...(typeof s.file === "string" ? { file: s.file } : {}),
    ...(typeof s.found === "string" ? { found: s.found } : {}),
    ...(typeof s.typed === "string" ? { typed: s.typed } : {}),
    ...(hits ? { hits } : {}),
    ...(session ? { session } : {}),
    ...(from ? { from } : {}),
  };
}

export function dataOf(state: NavState): NavData {
  const { v: _v, key: _key, from: _from, ...data } = state;
  return data;
}

/** The route and state of the current entry, read once when the app mounts. */
export function currentNav(): { route: Route | null; state: NavState | null } {
  return {
    route: parseRoute(window.location.hash),
    state: readNavState(window.history.state),
  };
}

function sameData(a: NavData, b: NavData): boolean {
  return (
    a.ctx === b.ctx &&
    a.q === b.q &&
    a.selQ === b.selQ &&
    a.file === b.file &&
    a.found === b.found &&
    a.typed === b.typed &&
    (a.hits ?? []).join() === (b.hits ?? []).join() &&
    JSON.stringify(a.session ?? null) === JSON.stringify(b.session ?? null)
  );
}

function newEntryKey(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The current URL with another hash; path and query stay (receipt links). */
function urlWith(hash: string): string {
  const { pathname, search } = window.location;
  return `${pathname}${search}${hash}`;
}

interface Entry {
  url: string;
  state: NavState;
}

export interface RouteSync {
  /** Names why the next state change happens; see `NavIntent`. */
  intend: (intent: NavIntent, sameNote?: boolean) => void;
  /** The current entry's key, for its `sessionStorage` record. */
  entryKey: string | null;
  /** Where the current entry was reached from (§4.1). */
  from: NavFrom | null;
}

export function useRouteSync(options: {
  snapshot: NavSnapshot;
  /** Takes over an entry's route and state (Back, Forward, a typed hash). */
  apply: (route: Route, data: NavData | null) => void;
  leave: Pick<LeaveGuard, "guard" | "hasUnsaved">;
}): RouteSync {
  const { snapshot } = options;
  const applyRef = useRef(options.apply);
  applyRef.current = options.apply;
  const leaveRef = useRef(options.leave);
  leaveRef.current = options.leave;

  // What the current history entry holds, as far as this hook wrote or read
  // it. Null until the entry carries a valid state of ours.
  const current = useRef<Entry | null>(null);
  const [entryKey, setEntryKey] = useState<string | null>(null);
  const [from, setFrom] = useState<NavFrom | null>(null);
  /** Hands the entry now current to the shell (its key and origin). */
  const publish = useCallback((state: NavState | null) => {
    setEntryKey(state?.key ?? null);
    setFrom(state?.from ?? null);
  }, []);
  if (current.current === null) {
    const state = readNavState(window.history.state);
    if (state) current.current = { url: window.location.href, state };
  }
  const pending = useRef<{ intent: NavIntent; sameNote: boolean } | null>(null);
  // Set while the history moves back on behalf of an answered leave question:
  // the `popstate` that follows is the move the person already agreed to.
  const bypass = useRef(false);

  const intend = useCallback((intent: NavIntent, sameNote = false) => {
    pending.current = { intent, sameNote };
  }, []);
  // The intent this render was made with. React runs a pending effect of an
  // earlier render before it renders the next change: a click that comes
  // right after a render (search results arriving, then a hit clicked at
  // once) has its intent read by that earlier effect. Spent there, the
  // click's own render would find none: it would replace the list's entry
  // instead of adding one, and the note would have no way Back. Each effect
  // therefore uses and spends only the intent of its own render.
  const intentOfRender = pending.current;

  // Write after every render. Comparing against the entry (rather than
  // watching dependencies) makes a render that changed nothing write nothing,
  // and drops an intent whose change never came, so it cannot be applied to
  // an unrelated later change.
  useEffect(() => {
    const intent = intentOfRender;
    if (pending.current === intent) pending.current = null;
    const cur = current.current;
    const hash = routeHash(snapshot.route);
    const curRoute = cur ? parseRoute(new URL(cur.url).hash) : null;
    if (cur && curRoute && routeHash(curRoute) === hash && sameData(cur.state, snapshot.data)) {
      if (entryKey !== cur.state.key) publish(cur.state);
      return;
    }
    const mode =
      cur && curRoute && intent ? historyMode(intent.intent, curRoute, snapshot.route, intent.sameNote) : "replace";
    const key = mode === "push" || !cur ? newEntryKey() : cur.state.key;
    const origin: NavFrom | undefined =
      mode === "push" && cur && curRoute
        ? {
            hash: routeHash(curRoute),
            ctx: cur.state.ctx,
            q: cur.state.q,
            ...(cur.state.file ? { file: cur.state.file } : {}),
          }
        : cur?.state.from;
    const state: NavState = {
      v: 1,
      key,
      ...snapshot.data,
      ...(origin ? { from: origin } : {}),
    };
    const url = urlWith(hash);
    try {
      if (mode === "push") window.history.pushState(state, "", url);
      else window.history.replaceState(state, "", url);
    } catch {
      // Browsers cap how often the history may be written (Safari: 100 per
      // 30 s) and throw beyond it. Typing replaces on every keystroke; losing
      // the latest text of a search in its entry is acceptable, breaking the
      // app over it is not.
      return;
    }
    current.current = { url: window.location.href, state };
    if (entryKey !== key || from !== (state.from ?? null)) publish(state);
  });

  useEffect(() => {
    const adopt = (): void => {
      const route = parseRoute(window.location.hash) ?? { page: "start" };
      const state = readNavState(window.history.state);
      // A typed hash has no state: the next write gives the entry one.
      current.current = state ? { url: window.location.href, state } : null;
      publish(state);
      applyRef.current(route, state ? dataOf(state) : null);
    };

    const onMove = (): void => {
      const cur = current.current;
      // `hashchange` follows `popstate` for the same move, and follows our
      // own `pushState` below. Both leave the location where we already are.
      if (cur && window.location.href === cur.url && readNavState(window.history.state)?.key === cur.state.key) {
        return;
      }
      if (bypass.current) {
        bypass.current = false;
        adopt();
        return;
      }
      // §3.2: Back cannot be stopped in advance — `popstate` comes after the
      // history has moved. With unsaved text, put the old address back at
      // once (so the address bar never shows a page that is not shown), then
      // ask. As written in §3.2: `pushState`, not a jump
      // back by a counted delta. Its cost, accepted: the entries that were
      // ahead of the page left are dropped (a push cuts the forward history),
      // and after Forward the old page lies ahead of the target, once.
      if (cur && leaveRef.current.hasUnsaved()) {
        window.history.pushState(cur.state, "", cur.url);
        leaveRef.current.guard(() => {
          // Saved or discarded: now take the step that was asked for. The
          // step it lands on is the target, one back from the restored page.
          bypass.current = true;
          window.history.back();
        });
        return;
      }
      adopt();
    };

    window.addEventListener("popstate", onMove);
    window.addEventListener("hashchange", onMove);
    return () => {
      window.removeEventListener("popstate", onMove);
      window.removeEventListener("hashchange", onMove);
    };
  }, [publish]);

  return { intend, entryKey, from };
}

/**
 * The shell's page state, as far as an entry restores it. `sel.file` is
 * optional: a deep link (`#/note/<id>` in a new tab) knows only the id, and
 * the shell finds the note in the corpus once it is loaded.
 */
export interface PageState {
  started: boolean;
  ctx: Context;
  q: string;
  sel: { id: string; file?: string } | null;
  selQ: string | null;
  /** §4.3: hit sections of the open note; null without a hit bar. */
  hits: string[] | null;
  /** §4.4: the session of a note in review, or of a quarantine entry. */
  session: NavSession | null;
}

/**
 * The page state an entry stands for. `fallbackCtx` is used where the entry
 * names none (a start page without state keeps the context shown).
 *
 * A note never opens in the quarantine context: that context lists entries,
 * not notes, and shows no note beside them (`App.tsx` `renderDetail`).
 */
export function pageStateOf(route: Route, data: NavData | null, fallbackCtx: Context): PageState {
  const q = data?.q ?? "";
  switch (route.page) {
    case "start":
      return {
        started: false,
        ctx: data?.ctx ?? fallbackCtx,
        q,
        sel: null,
        selQ: null,
        hits: null,
        session: null,
      };
    case "list":
      return {
        started: true,
        ctx: route.ctx,
        q,
        sel: null,
        selQ: null,
        hits: null,
        session: null,
      };
    case "note": {
      const ctx = data?.ctx && data.ctx !== "quarantine" ? data.ctx : "all";
      return {
        started: true,
        ctx,
        q,
        sel: {
          id: route.sectionId,
          ...(data?.file ? { file: data.file } : {}),
        },
        selQ: null,
        hits: data?.hits ?? null,
        session: data?.session?.kind === "review" ? data.session : null,
      };
    }
    case "quarantine": {
      const selQ = data?.selQ && !data.selQ.startsWith("unaddr:") ? data.selQ : null;
      return {
        started: true,
        ctx: "quarantine",
        q,
        sel: null,
        selQ,
        hits: null,
        session: data?.session?.kind === "quarantine" ? data.session : null,
      };
    }
    case "unaddressed": {
      const selQ = data?.selQ?.startsWith("unaddr:") ? data.selQ : null;
      return {
        started: true,
        ctx: "quarantine",
        q,
        sel: null,
        selQ,
        hits: null,
        session: null,
      };
    }
  }
}

/**
 * The entry a page state stands for. Inverse of `pageStateOf` for every state
 * the shell can be in. `noteFile` is the note's file once resolved.
 */
export function snapshotOf(p: PageState, noteFile?: string): NavSnapshot {
  const base = { ctx: p.ctx, q: p.q };
  if (!p.started) return { route: { page: "start" }, data: base };
  if (p.ctx === "quarantine" && p.selQ) {
    return {
      route: {
        page: p.selQ.startsWith("unaddr:") ? "unaddressed" : "quarantine",
      },
      data: {
        ...base,
        selQ: p.selQ,
        ...(p.session?.kind === "quarantine" ? { session: p.session } : {}),
      },
    };
  }
  if (p.sel && p.ctx !== "quarantine") {
    const file = noteFile ?? p.sel.file;
    return {
      route: { page: "note", sectionId: p.sel.id },
      data: {
        ...base,
        ...(file ? { file } : {}),
        ...(p.hits && p.hits.length > 0 ? { hits: p.hits } : {}),
        ...(p.session?.kind === "review" ? { session: p.session } : {}),
      },
    };
  }
  return { route: { page: "list", ctx: p.ctx }, data: base };
}

/** What the «back» link of a page names (§4.1). */
export type BackLink = { kind: "start" } | { kind: "list"; ctx: Context; q: string } | { kind: "note"; file?: string };

/**
 * The «back» link for an entry reached from `from`. Without an origin (a deep
 * link, a new tab) it names the start page, and the shell goes there instead
 * of stepping out of the editor.
 */
export function backLinkOf(from: NavFrom | null): BackLink {
  if (!from) return { kind: "start" };
  const route = parseRoute(from.hash);
  if (!route || route.page === "start") return { kind: "start" };
  if (route.page === "note") {
    return { kind: "note", ...(from.file ? { file: from.file } : {}) };
  }
  if (route.page === "list") return { kind: "list", ctx: route.ctx, q: from.q };
  // A quarantine entry or an unaddressed file: both belong to that list.
  return { kind: "list", ctx: "quarantine", q: from.q };
}
