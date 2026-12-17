import { useEffect, useRef } from "react";
import { loadNavRecord, saveNavRecord } from "../lib/nav-store.js";
import type { Route } from "../lib/route.js";

/**
 * The list's scroll position per history entry: for Back from a note (the
 * list is rebuilt) and for a reload of the tab. Restored once each time the
 * list appears: afterwards the person's own scrolling counts.
 */
export function useListScroll(opts: {
  started: boolean;
  entryKey: string | null;
  listLength: number;
  page: Route["page"];
}): void {
  const { started, entryKey, listLength, page } = opts;
  const restoredFor = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `page` is the trigger: see the comment at the list of dependencies.
  useEffect(() => {
    if (!started || !entryKey) return;
    const el = document.querySelector<HTMLElement>(".workbody .rlist .rows");
    // No list on this page (a note): the list shown next is a new one and
    // starts at the top, so it needs restoring even for an entry restored
    // before. Without this, Back from a note leaves the list at 0.
    if (!el) {
      restoredFor.current = null;
      return;
    }
    if (restoredFor.current !== entryKey && listLength > 0) {
      const saved = loadNavRecord(entryKey).listScroll;
      if (saved !== undefined) el.scrollTop = saved;
      restoredFor.current = entryKey;
    }
    let frame = 0;
    const onScroll = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => saveNavRecord(entryKey, { listScroll: el.scrollTop }));
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
    // `page` too: whether the list is shown follows it, and `entryKey` can
    // change one render earlier. Without it, the effect ran once with no list
    // (still the note page), and when the list came it did not run again:
    // the list started at 0, and the note's row brought into view
    // («nearest») left it at the row's edge instead of where one left
    // (5 to 11 of 20 runs).
  }, [started, entryKey, listLength, page]);
}
