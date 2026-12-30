import { type RefObject, useEffect } from "react";

/**
 * Hands the height of a sticky head to CSS, as `--head-h` on the area that
 * scrolls below it: a note page's head, and the line at the top of the list.
 *
 * The head's height changes with what is in it — a run, a match bar, a long
 * path that wraps, a narrow screen. Fixed values (120, then 168 px) left the
 * gap between head and note «sometimes large, sometimes right», and set the
 * outline column at a different height than the note's first line. Measured,
 * the outline starts level with the note, and a jump lands just below the
 * head (`scroll-margin-top`), whatever the head holds.
 */
export function useHeadHeight(head: RefObject<HTMLElement | null>, active: boolean, resetKey?: unknown): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: `resetKey` is the trigger: the caller passes the note, and another note may have a head of another height.
  useEffect(() => {
    const el = head.current;
    const scroller = el?.parentElement;
    if (!active || !el || !scroller) return;
    const apply = (): void => {
      scroller.style.setProperty("--head-h", `${Math.round(el.getBoundingClientRect().height)}px`);
    };
    apply();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, [head, active, resetKey]);
}
