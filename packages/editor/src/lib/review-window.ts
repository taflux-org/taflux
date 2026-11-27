/**
 * Which review blocks stand open while a note is read (decided 2026-11-09,
 * «Fenster offener Prüfblöcke», docs/uebergabe/2026-11-09.md#tfx-8a92c52). Pure, so the
 * rules are tested without a page.
 *
 * A review block is a waiting section shown with what there is to check and
 * «Confirm». Opening every waiting section would turn a note with forty new
 * sections into a form; opening none would bring back the three steps the
 * block exists to remove. So a few stand open, and the number holds:
 *
 * 1. On opening, the first `WINDOW_SIZE` waiting sections in file order are
 *    open, the rest closed (label only). A section with an open
 *    contradiction is open as well but does not count: it cannot be
 *    confirmed and would hold a place for good.
 * 2. A closed block shows no «Confirm». Opened by the person, it is open like
 *    the others.
 * 3. The number holds. A confirmed block closes, and the next waiting section
 *    after it in file order that is not open yet opens; none after it, the
 *    search goes on from the top. Eight open, one confirmed: eight open.
 * 4. What the person closed stays closed while the note is open; otherwise
 *    rule 3 would open again what they skipped.
 *
 * The person's own opening and closing change the number, as asked.
 */

/** How many waiting sections stand open when a note is opened. */
export const WINDOW_SIZE = 5;

export interface WindowInput {
  /** Every section id of the note, in file order. */
  order: readonly string[];
  /** Waiting for review. */
  waiting: ReadonlySet<string>;
  /** Touched by an open contradiction. */
  contradicted: ReadonlySet<string>;
}

/** Shown as a review block when open: waiting, or in an open contradiction. */
export function isBlock(input: WindowInput, id: string): boolean {
  return input.waiting.has(id) || input.contradicted.has(id);
}

/** Can fill a place in the window: waiting and confirmable. */
function counts(input: WindowInput, id: string): boolean {
  return input.waiting.has(id) && !input.contradicted.has(id);
}

/** Rule 1: what stands open when the note is opened. */
export function initialOpen(
  input: WindowInput,
  size: number = WINDOW_SIZE,
): Set<string> {
  const open = new Set<string>();
  let placed = 0;
  for (const id of input.order) {
    if (input.contradicted.has(id)) open.add(id);
    else if (counts(input, id) && placed < size) {
      open.add(id);
      placed++;
    }
  }
  return open;
}

/**
 * Rule 3: after `confirmed` was confirmed. Returns the new open set and the
 * section that opened in its place (null: nothing left to open). `closed`
 * holds what the person closed (rule 4). The confirmed id is not opened
 * again, even while the reload still lists it as waiting.
 */
export function afterConfirm(
  input: WindowInput,
  open: ReadonlySet<string>,
  closed: ReadonlySet<string>,
  confirmed: string,
): { open: Set<string>; opened: string | null } {
  const next = new Set(open);
  next.delete(confirmed);
  const at = input.order.indexOf(confirmed);
  const candidate = (id: string): boolean =>
    id !== confirmed && counts(input, id) && !next.has(id) && !closed.has(id);
  const after = input.order.slice(at + 1).find(candidate);
  const opened = after ?? input.order.slice(0, Math.max(0, at)).find(candidate);
  if (opened) next.add(opened);
  return { open: next, opened: opened ?? null };
}

/**
 * Rule 6: where the focus goes after `confirmed`: the next open block after
 * it in file order, else the first open one from the top. Null: none open.
 */
export function nextOpenAfter(
  order: readonly string[],
  open: ReadonlySet<string>,
  confirmed: string,
): string | null {
  const at = order.indexOf(confirmed);
  const isOpen = (id: string): boolean => id !== confirmed && open.has(id);
  return (
    order.slice(at + 1).find(isOpen) ??
    order.slice(0, Math.max(0, at)).find(isOpen) ??
    null
  );
}
