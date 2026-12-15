import type { NoteState, SectionState, VerifiedEntry } from "./types.js";
import { isHumanActor, isProcessActor } from "./actor-kinds.js";

/**
 * Which entries of a section's `verified` list stay in the header
 * (ADR 0082). Without this rule the list only grew: a section confirmed
 * every year by many people would carry hundreds of entries, and the
 * header hundreds of lines, although trust (`deriveSection`) needs only a
 * person's entry for the current text. The dropped entries stay in the git
 * history.
 *
 * Kept, each once:
 *  - of the `human:` entries: the newest of each person (what
 *    `deriveSection` needs: whoever confirmed the current text did so with
 *    their newest entry), the newest `NEWEST_HUMAN_KEPT` (what happened
 *    last, readable without git) and the oldest (who confirmed first);
 *  - of the `process:` entries: only the newest (all `deriveSection` needs);
 *  - an entry by neither kind: kept, so that the gate names it instead of
 *    the rule hiding it.
 *
 * No time limit: the result depends only on the list, never on today's
 * date, so the gate can recompute it exactly at any later time
 * (ADR 0082, Considered Options).
 *
 * «Newest» goes by `at`; of two entries with the same instant the later in
 * the list counts as newer. The kept entries keep their order.
 */
export const NEWEST_HUMAN_KEPT = 5;

export function compactVerified(
  entries: readonly VerifiedEntry[],
): VerifiedEntry[] {
  const ms = entries.map((e) => instantMs(e.at));
  // Newest first; equal instants: the later position is newer.
  const newestFirst = (idx: number[]): number[] =>
    // biome-ignore lint/style/noNonNullAssertion: idx holds positions of entries, and ms has one value per entry.
    [...idx].sort((a, b) => ms[b]! - ms[a]! || b - a);

  const keep = new Set<number>();
  const humans = newestFirst(
    entries.flatMap((e, i) => (isHumanActor(e.by) ? [i] : [])),
  );
  const seen = new Set<string>();
  for (const i of humans) {
    // biome-ignore lint/style/noNonNullAssertion: humans holds positions of entries.
    const by = entries[i]!.by;
    if (seen.has(by)) continue;
    seen.add(by);
    keep.add(i);
  }
  for (const i of humans.slice(0, NEWEST_HUMAN_KEPT)) keep.add(i);
  const oldestHuman = humans.at(-1);
  if (oldestHuman !== undefined) keep.add(oldestHuman);

  const processes = newestFirst(
    entries.flatMap((e, i) => (isProcessActor(e.by) ? [i] : [])),
  );
  const newestProcess = processes[0];
  if (newestProcess !== undefined) keep.add(newestProcess);

  entries.forEach((e, i) => {
    if (!isHumanActor(e.by) && !isProcessActor(e.by)) keep.add(i);
  });
  return entries.filter((_, i) => keep.has(i));
}

/** The section with its list compacted; the same object when nothing drops. */
export function compactSectionVerified(s: SectionState): SectionState {
  if (!s.verified || s.verified.length === 0) return s;
  const kept = compactVerified(s.verified);
  return kept.length === s.verified.length ? s : { ...s, verified: kept };
}

/** Every section of the note compacted (ADR 0082). */
export function compactNoteVerified(note: NoteState): NoteState {
  let changed = false;
  const sections = note.sections.map((s) => {
    const c = compactSectionVerified(s);
    if (c !== s) changed = true;
    return c;
  });
  return changed ? { ...note, sections } : note;
}

/** Instants compare only after parsing; an unreadable one counts as oldest. */
function instantMs(at: string): number {
  const t = new Date(at).getTime();
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
}
