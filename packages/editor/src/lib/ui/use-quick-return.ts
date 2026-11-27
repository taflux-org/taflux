/**
 * Jumps on a note page: match bar ↑/↓, run ← / →, Alt+↑/↓, the outline,
 * opening a note.
 *
 * Until 2026-11-13 this module also held «quick return» for the app bar of
 * a note page (variant E, 2026-10-03; jump rule 2026-10-04): the app bar
 * scrolled away and glided back on scrolling up, and a jump took it away
 * for good. Reverted at the user's request — the bar now stays (App.tsx),
 * and the empty place it left above the note after a jump is gone with it.
 * The name of the module stayed so the imports did.
 */

/** Scrolls `el` into view as a jump. */
export function jumpIntoView(
  el: Element | null | undefined,
  options: ScrollIntoViewOptions,
): void {
  if (!el) return;
  el.scrollIntoView?.(options);
}
