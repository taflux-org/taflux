import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import type { Adapter, QuarantineItem } from "../lib/adapter.js";
import type { Row } from "../lib/corpus.js";
import type { I18n, Locale } from "../lib/i18n.js";
import type { Context, ParsedQuery } from "../lib/query.js";
import type { NavIntent, Route } from "../lib/route.js";
import {
  entryWaits,
  nextWaiting,
  type RunCheck,
  runTally,
  splitEntryKey,
  stepTarget,
  stillWaiting,
  withDone,
} from "../lib/run.js";
import { scrollToSection } from "../lib/ui/scroll-to-section.js";
import { PAGE_SIZE } from "../lib/use-found-rows.js";
import type { NavSession } from "../lib/use-route.js";
import { quarantineKey } from "../panels/ResultList.js";
import type { Jump, Selection } from "./nav.js";

/**
 * Review and quarantine runs: a list worked through entry by entry. The
 * rules are in lib/run.ts; this hook asks the server and moves between the
 * entries.
 *
 * A run starts where its list is opened: the entries in their order then.
 * It asks the server for its own entries after every reload
 * (`find_sections` with `sections`), not the whole list. An entry that left
 * the list without the person (confirmed in another window, by an agent) is
 * skipped by ← → and counted apart at the end.
 *
 * Called in App.tsx where the run's effects stood: the effect that reacts to
 * a fresh list reads the check of the effect before it.
 */
export function useRun(
  adapter: Adapter,
  opts: {
    page: Route["page"];
    ctx: Context;
    sel: Selection;
    noteFile: string | undefined;
    selQ: string | null;
    session: NavSession | null;
    /** The results list shown, for «Confirm» outside a run. */
    rows: Row[];
    quarantine: QuarantineItem[];
    reviewSince: string;
    /** The list also holds what only others can settle (ADR 0125). */
    reviewAll: boolean;
    listParsed: ParsedQuery;
    locale: Locale;
    listReload: number;
    listAfterOwnWrite: boolean;
    t: I18n["t"];
    guard: (go: () => void) => void;
    intend: (intent: NavIntent, sameNote?: boolean) => void;
    jump: Jump;
    set: {
      started: (v: boolean) => void;
      ctx: (c: Context) => void;
      q: (text: string) => void;
      sel: (s: Selection) => void;
      selQ: (key: string | null) => void;
      hits: (h: string[] | null) => void;
      session: Dispatch<SetStateAction<NavSession | null>>;
    };
  },
) {
  const { page, ctx, sel, noteFile, selQ, session, rows, quarantine, reviewSince, reviewAll, listParsed, locale } =
    opts;
  const { listReload, listAfterOwnWrite, t, guard, intend, jump, set } = opts;

  // What still waits now, in review, whoever can settle it: under the
  // four-eyes principle an entry she just corrected is no longer hers, but
  // the run must not take it for dealt with elsewhere. An entry not asked about yet came from
  // the list just now and counts as waiting (lib/run.ts `stillWaiting`).
  const [runCheck, setRunCheck] = useState<RunCheck | null>(null);
  const runItems = session?.kind === "review" ? session.items : null;
  const runItemsKey = runItems ? `${runItems.length}:${runItems[0] ?? ""}` : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked again after every reload (`listReload`) and when the run grows (`runItemsKey`); `runItems` and `listAfterOwnWrite` are read as they are then.
  useEffect(() => {
    if (!runItems) {
      setRunCheck(null);
      return;
    }
    let cancelled = false;
    const keys = [...runItems];
    void (async () => {
      const still = new Set<string>();
      for (let i = 0; i < keys.length; i += PAGE_SIZE) {
        const chunk = keys.slice(i, i + PAGE_SIZE).map((k) => {
          const { file, id } = splitEntryKey(k);
          return { file, section_id: id };
        });
        try {
          const res = await adapter.callTool("find_sections", {
            view: "review",
            since: reviewSince,
            sections: chunk,
            limit: PAGE_SIZE,
            ...(listAfterOwnWrite ? { fresh: true } : {}),
          });
          // Not answered: the last check stays (no entry looks gone).
          if (res.isError) return;
          const found = (res.structuredContent?.rows ?? []) as { file: string; id: string }[];
          for (const r of found) still.add(`${r.file}#${r.id}`);
        } catch {
          return;
        }
      }
      if (!cancelled) setRunCheck({ asked: new Set(keys), still });
    })();
    return () => {
      cancelled = true;
    };
  }, [adapter, listReload, runItemsKey, reviewSince]);

  const quarantineOpen = useMemo(() => new Set(quarantine.map(quarantineKey)), [quarantine]);
  /** Whether an entry of `run` is still on its list now. */
  const listedIn =
    (run: NavSession) =>
    (key: string): boolean =>
      run.kind === "review" ? stillWaiting(runCheck, key) : quarantineOpen.has(key);
  const sessionKey =
    session?.kind === "review" && page === "note" && sel && noteFile
      ? `${noteFile}#${sel.id}`
      : session?.kind === "quarantine" && page === "quarantine"
        ? selQ
        : null;
  /** The entry shown, as a position in the run; -1 outside a run. */
  const sessionPos = session && sessionKey ? session.items.indexOf(sessionKey) : -1;

  const openInRun = (run: NavSession, key: string): void => {
    if (run.kind === "review") {
      const { file, id } = splitEntryKey(key);
      jump(file, id, "review-step", null, run);
    } else {
      intend("review-step");
      set.selQ(key);
      set.session(run);
    }
  };
  const target = (dir: 1 | -1): string | null =>
    session ? stepTarget(session, sessionPos, dir, listedIn(session)) : null;
  /** ← (`-1`) or → (`1`) in the run, if there is an entry that way. */
  const step = (dir: 1 | -1): void => {
    const key = target(dir);
    if (session && key) openInRun(session, key);
  };

  /** The closing message, counted apart. */
  const [endNote, setEndNote] = useState<string | null>(null);
  useEffect(() => {
    if (page !== "list") setEndNote(null);
  }, [page]);
  const endRun = (run: NavSession): void => {
    const { done, elsewhere, skipped } = runTally(run, listedIn(run));
    const review = run.kind === "review";
    setEndNote(
      done === run.items.length
        ? t(review ? "session.reviewAll" : "session.doneAll", { count: done })
        : [
            t(review ? "session.reviewed" : "session.done", { count: done }),
            ...(skipped > 0 ? [t("session.skipped", { count: skipped })] : []),
            ...(elsewhere > 0
              ? [t(review ? "session.reviewElsewhere" : "session.doneElsewhere", { count: elsewhere })]
              : []),
          ].join(", "),
    );
    // Back to the list of the run; a replace, like every step of it.
    intend("review-step");
    set.session(null);
    set.sel(null);
    set.selQ(null);
  };
  /**
   * An entry confirmed (review) or released/discarded (quarantine): on to the
   * next one that still waits, further on in the run. Entries left behind by
   * → stay behind; at the end of the run, the list and the message.
   */
  const finishEntry = (run: NavSession, key: string): void => {
    const next = withDone(run, key);
    const ahead = nextWaiting(next, next.items.indexOf(key), listedIn(next));
    if (ahead) openInRun(next, ahead);
    else endRun(next);
  };

  /**
   * One page of the review stack as it stands: without words or filters for
   * a run started from the command mode, with them for a run that has come
   * to the end of what it holds.
   */
  const reviewPage = async (offset: number, withQuery = false): Promise<Row[]> => {
    const res = await adapter.callTool("find_sections", {
      ...(withQuery ? { words: listParsed.terms, filters: listParsed.filters } : {}),
      view: "review",
      // A run from the command mode is over her own tasks, as its count says.
      ...(withQuery && reviewAll ? {} : { mine: true }),
      since: reviewSince,
      locale,
      offset,
      limit: PAGE_SIZE,
    });
    if (res.isError) return [];
    return (res.structuredContent?.rows ?? []) as Row[];
  };

  // A review run holds the entries of the list loaded when it started (100
  // a page, Entscheid 31). On reaching the last of them it asks the server
  // for the next ones of the same list and goes on. From the first page
  // again, not from an offset: entries confirmed in the run have left the
  // list, so an offset would skip as many.
  const extendingRun = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reviewPage` reads the query of this render; a run keeps its list.
  useEffect(() => {
    if (session?.kind !== "review" || sessionPos < 0) return;
    if (sessionPos < session.items.length - 1) return;
    const mark = `${session.items.length}:${session.items[0] ?? ""}`;
    if (extendingRun.current === mark) return;
    extendingRun.current = mark;
    const held = session.items.length;
    const have = new Set(session.items);
    void (async () => {
      for (let offset = 0; ; offset += PAGE_SIZE) {
        const batch = await reviewPage(offset, true);
        const fresh = batch.map((r) => `${r.file}#${r.id}`).filter((k) => !have.has(k));
        if (fresh.length > 0) {
          set.session((s) =>
            s && s.kind === "review" && s.items.length === held ? { ...s, items: [...s.items, ...fresh] } : s,
          );
          return;
        }
        if (batch.length < PAGE_SIZE) return;
      }
    })();
  }, [session, sessionPos]);

  // The list just reloaded, and the entry shown has left it without the
  // person: dealt with elsewhere (another window, an agent). It is skipped
  // and counted apart at the end. Only a fresh list counts: the empty one
  // the app starts with would make every entry look gone.
  const firstRunCheck = useRef(runCheck);
  const firstQuarantine = useRef(quarantine);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs only when a list arrives (`runCheck`, `quarantine`); the run itself is read from this render.
  useEffect(() => {
    if (!session || sessionPos < 0 || !sessionKey) return;
    const fresh =
      session.kind === "review"
        ? runCheck !== null && runCheck !== firstRunCheck.current
        : quarantine !== firstQuarantine.current;
    if (!fresh) return;
    const listed = listedIn(session);
    if (session.mine.includes(sessionKey) || entryWaits(session, sessionKey, listed)) return;
    const ahead = nextWaiting(session, sessionPos, listed);
    if (ahead) openInRun(session, ahead);
    else endRun(session);
  }, [runCheck, quarantine]);

  /**
   * After a confirmation in the review view, opens (but does not confirm)
   * the next section: in a run the next one that waits, else the next row
   * of the list, which still contains the confirmed row.
   */
  const onConfirmed = (file: string, id: string): void => {
    if (ctx !== "review") return;
    if (session?.kind === "review" && sessionPos >= 0) {
      finishEntry(session, `${file}#${id}`);
      return;
    }
    const i = rows.findIndex((r) => r.file === file && r.id === id);
    const next = i >= 0 ? (rows[i + 1] ?? rows[i - 1] ?? null) : null;
    if (next) jump(next.file, next.id, "review-step");
    else {
      intend("review-step");
      set.sel(null);
    }
  };

  /**
   * Runs started from the command mode («/»): the first waiting entry,
   * opened as the start of a run over the whole stack — what «Review stack
   * waiting — Open» leads to, one step further. Only when something waits.
   * The review run gets the stack's first page from the server and loads
   * more when it gets to the end of what it has.
   */
  const startReviewRun = async (): Promise<void> => {
    const stack = await reviewPage(0);
    const first = stack[0];
    if (!first) return;
    guard(() => {
      intend("open-hit");
      set.started(true);
      set.ctx("review");
      set.q("");
      set.selQ(null);
      set.hits(null);
      set.sel({ file: first.file, id: first.id });
      set.session({
        kind: "review",
        items: stack.map((r) => `${r.file}#${r.id}`),
        mine: [],
      });
      scrollToSection(first.id);
    });
  };
  const startQuarantineRun = (): void => {
    const first = quarantine[0];
    if (!first) return;
    guard(() => {
      intend("open-entry");
      set.started(true);
      set.ctx("quarantine");
      set.q("");
      set.sel(null);
      set.selQ(quarantineKey(first));
      set.session({
        kind: "quarantine",
        items: quarantine.map(quarantineKey),
        mine: [],
      });
    });
  };

  return {
    sessionPos,
    canStep: (dir: 1 | -1): boolean => target(dir) !== null,
    step,
    endNote,
    dismissEndNote: () => setEndNote(null),
    finishEntry,
    onConfirmed,
    startReviewRun,
    startQuarantineRun,
  };
}
