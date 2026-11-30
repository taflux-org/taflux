/**
 * Jumps on a note page: match bar ↑/↓, run ← / →, Alt+↑/↓, the outline,
 * opening a note. The app bar stays (App.tsx); the module keeps its name.
 */

/** Scrolls `el` into view as a jump. */
export function jumpIntoView(
  el: Element | null | undefined,
  options: ScrollIntoViewOptions,
): void {
  if (!el) return;
  el.scrollIntoView?.(options);
}
