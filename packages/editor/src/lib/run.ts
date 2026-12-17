import type { NavSession } from "./use-route.js";

/**
 * The rules of a run: a review or quarantine list worked through entry by
 * entry, with ← → between the entries. A run holds its entries in the order
 * its list had when it started. Later changes to the list (a new entry, one
 * confirmed in another window or by an agent) do not reorder it; an entry
 * that left the list without the person is skipped and counted apart at the
 * end.
 *
 * Pure functions, so the shell's hook (shell/use-run.ts) only asks the
 * server and moves between pages. `listed` says whether an entry is still on
 * its list now: in review by the server's last answer (`stillWaiting`), in
 * quarantine by the quarantine list loaded.
 */

/** An entry's key in a run, as in the lists: `<file>#<section id>`. */
export function splitEntryKey(key: string): { file: string; id: string } {
  const i = key.lastIndexOf("#");
  return { file: key.slice(0, i), id: key.slice(i + 1) };
}

/**
 * The server's last answer on a review run's entries: which were asked about
 * (`asked`), and which of those still wait (`still`).
 */
export interface RunCheck {
  asked: ReadonlySet<string>;
  still: ReadonlySet<string>;
}

/**
 * Whether a review entry is still on the review list. An entry not asked
 * about yet came from the list just now and counts as waiting; without an
 * answer at all, every entry does. Otherwise a run would end before the
 * server had answered once.
 */
export function stillWaiting(check: RunCheck | null, key: string): boolean {
  return !check?.asked.has(key) || check.still.has(key);
}

/** Still to do in this run: not done by the person, and still listed. */
export function entryWaits(run: NavSession, key: string, listed: (key: string) => boolean): boolean {
  return !run.mine.includes(key) && listed(key);
}

/**
 * Where ← → may stop: what still waits, and — in review — what the person
 * confirmed in this run (shown, without «Confirm»). A quarantine entry dealt
 * with is gone, so there is nothing to show.
 */
export function entryReachable(run: NavSession, key: string, listed: (key: string) => boolean): boolean {
  return entryWaits(run, key, listed) || (run.kind === "review" && run.mine.includes(key));
}

/** The entry ← (`-1`) or → (`1`) leads to from position `at`, or null. */
export function stepTarget(run: NavSession, at: number, dir: 1 | -1, listed: (key: string) => boolean): string | null {
  if (at < 0) return null;
  for (let i = at + dir; i >= 0 && i < run.items.length; i += dir) {
    const key = run.items[i];
    if (key !== undefined && entryReachable(run, key, listed)) return key;
  }
  return null;
}

/**
 * The next entry after position `at` that still waits. Entries left behind
 * by → stay behind: the run does not turn back to them.
 */
export function nextWaiting(run: NavSession, at: number, listed: (key: string) => boolean): string | undefined {
  return run.items.slice(at + 1).find((k) => entryWaits(run, k, listed));
}

/** The run with `key` counted as done by the person. */
export function withDone(run: NavSession, key: string): NavSession {
  return run.mine.includes(key) ? run : { ...run, mine: [...run.mine, key] };
}

/**
 * The counts of the closing message: done by the person, dealt with
 * elsewhere (left the list without the person), and skipped (still waiting,
 * passed over with →).
 */
export function runTally(
  run: NavSession,
  listed: (key: string) => boolean,
): { done: number; elsewhere: number; skipped: number } {
  const done = run.mine.length;
  const elsewhere = run.items.filter((k) => !run.mine.includes(k) && !entryWaits(run, k, listed)).length;
  return { done, elsewhere, skipped: run.items.length - done - elsewhere };
}
