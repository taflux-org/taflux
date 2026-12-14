import { appendFile, mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { FileAuditLog } from "../audit.js";

/**
 * The log of edge suggestions (ADR 0085): `.taflux/edge-suggestions/
 * <yyyy-mm>.jsonl`, beside the audit log and like it never in git.
 *
 * WHO writes WHAT:
 *  - the process `taflux-suggester` appends a `suggested` line per
 *    suggestion that passed every check, and a `withdrawn` line when a
 *    better suggestion of a later run takes the place of an open one
 *    (ADR 0087);
 *  - the editor's server appends a `settled` line when a person accepts
 *    or rejects one.
 * Both read it: the process to know what is open or was rejected, the
 * editor's server to list what a person may decide. A suggestion names a
 * section's id and title: whoever shows it filters by the reader's circle.
 */

export const SUGGESTION_DIR = ".taflux/edge-suggestions";

export interface SuggestionEnd {
  file: string;
  section_id: string;
  /** Fingerprint of the section's text when the suggestion was made. */
  hash: string;
}

export interface SuggestedLine {
  kind: "suggested";
  at: string;
  /**
   * The section that would own the edge: the one the edge belongs to by
   * its meaning, not necessarily the one that changed (ADR 0087).
   */
  from: SuggestionEnd;
  to: SuggestionEnd;
  rel: string;
  /** Why, in one line: the person who decides reads it. */
  note: string;
  /**
   * The model saw an exception or «both hold, each for itself», which
   * arise only from resolving a contradiction (ADR 0018, ADR 0036). Then
   * `rel` is the contradiction, and this is what the model named and the
   * outcome it recommends; the editor offers «Resolve…» with it chosen.
   */
  resolve_as?: { rel: string; outcome: "exception" | "parallel" };
}

/**
 * A suggestion taken back for a better one (ADR 0087,
 * docs/entwurf/kantenvorschlaege-ueberarbeitung.md#tfx-1983a54). No
 * rejection: it may be suggested again by a later run.
 */
export interface WithdrawnLine {
  kind: "withdrawn";
  at: string;
  from_section_id: string;
  to_section_id: string;
  rel: string;
}

export interface SettledLine {
  kind: "settled";
  at: string;
  from_section_id: string;
  to_section_id: string;
  rel: string;
  outcome: "accepted" | "rejected";
  /** The person's id. */
  by: string;
  /** The texts decided on: a rejection holds only for these two. */
  from_hash: string;
  to_hash: string;
}

export type SuggestionLine = SuggestedLine | SettledLine | WithdrawnLine;

export interface SuggestionLogPort {
  append(line: SuggestionLine): Promise<void>;
  /** Every line of the months from `since` on (all with ""), oldest first. */
  read(since: string): Promise<SuggestionLine[]>;
}

export const suggestionKey = (from: string, to: string, rel: string): string =>
  `${from}|${to}|${rel}`;

export class FileSuggestionLog implements SuggestionLogPort {
  constructor(private readonly root: string) {}

  async read(since: string): Promise<SuggestionLine[]> {
    const dir = join(this.root, SUGGESTION_DIR);
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return [];
    }
    const out: SuggestionLine[] = [];
    for (const name of names.filter((n) => /^\d{4}-\d{2}\.jsonl$/.test(n)).sort()) {
      if (since && name.slice(0, 7) < since.slice(0, 7)) continue;
      for (const line of (await readFile(join(dir, name), "utf8")).split("\n")) {
        if (!line.trim()) continue;
        try {
          const l = JSON.parse(line) as SuggestionLine;
          if (l.kind === "suggested" || l.kind === "settled" || l.kind === "withdrawn") out.push(l);
        } catch {
          // A torn last line (a crash while writing) is skipped.
        }
      }
    }
    return out;
  }

  async append(line: SuggestionLine): Promise<void> {
    const dir = join(this.root, SUGGESTION_DIR);
    await mkdir(dir, { recursive: true });
    await new FileAuditLog(this.root).ensureIgnoredOnce();
    await appendFile(join(dir, `${line.at.slice(0, 7)}.jsonl`), `${JSON.stringify(line)}\n`, "utf8");
  }
}

/**
 * The open suggestions: the newest `suggested` line per section pair and
 * type, made at or after `since`, with no `settled` or `withdrawn` line
 * after it.
 */
export function openSuggestions(
  lines: readonly SuggestionLine[],
  since: string,
): Map<string, SuggestedLine> {
  const open = new Map<string, SuggestedLine>();
  for (const l of lines) {
    if (l.kind === "suggested") {
      const k = suggestionKey(l.from.section_id, l.to.section_id, l.rel);
      if (l.at >= since) open.set(k, l);
      else open.delete(k);
      continue;
    }
    const k = suggestionKey(l.from_section_id, l.to_section_id, l.rel);
    const o = open.get(k);
    if (o && l.at >= o.at) open.delete(k);
  }
  return open;
}

/**
 * Whether the newest line for this pair and type withdrew it (ADR 0087):
 * the editor then says «no longer open» rather than «decided already».
 */
export function wasWithdrawn(
  lines: readonly SuggestionLine[],
  from: string,
  to: string,
  rel: string,
): boolean {
  let last: SuggestionLine | undefined;
  for (const l of lines) {
    const k =
      l.kind === "suggested"
        ? suggestionKey(l.from.section_id, l.to.section_id, l.rel)
        : suggestionKey(l.from_section_id, l.to_section_id, l.rel);
    if (k === suggestionKey(from, to, rel)) last = l;
  }
  return last?.kind === "withdrawn";
}

/** Whether a person rejected this pair and type for exactly these two texts. */
export function wasRejected(
  lines: readonly SuggestionLine[],
  from: SuggestionEnd,
  to: SuggestionEnd,
  rel: string,
): boolean {
  return lines.some(
    (l) =>
      l.kind === "settled" &&
      l.outcome === "rejected" &&
      l.from_section_id === from.section_id &&
      l.to_section_id === to.section_id &&
      l.rel === rel &&
      l.from_hash === from.hash &&
      l.to_hash === to.hash,
  );
}

/** Where the process keeps the last commit it handled and its queue. */
export interface SuggesterState {
  commit: string | null;
  /**
   * Sections waiting for their quiet time: id → file and last change.
   * `attempts` counts the failed tries of a section that is tried again;
   * a new change of its text starts it afresh.
   */
  pending: Record<string, { file: string; since: string; attempts?: number }>;
}

export interface SuggesterStatePort {
  load(): Promise<SuggesterState>;
  save(state: SuggesterState): Promise<void>;
}

export class FileSuggesterState implements SuggesterStatePort {
  constructor(private readonly root: string) {}

  private get path(): string {
    return join(this.root, SUGGESTION_DIR, "state.json");
  }

  async load(): Promise<SuggesterState> {
    try {
      const s = JSON.parse(await readFile(this.path, "utf8")) as SuggesterState;
      return { commit: s.commit ?? null, pending: s.pending ?? {} };
    } catch {
      return { commit: null, pending: {} };
    }
  }

  async save(state: SuggesterState): Promise<void> {
    await mkdir(join(this.root, SUGGESTION_DIR), { recursive: true });
    // Written beside and renamed, so a crash never leaves half a file.
    const tmp = `${this.path}.tmp`;
    await writeFile(tmp, JSON.stringify(state), "utf8");
    await rename(tmp, this.path);
  }
}
