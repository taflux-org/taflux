import { appendFile, mkdir, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

import { FileAuditLog } from "./audit.js";

/**
 * Proposals «this older section may be outdated» found after a person
 * created a section (ADR 0079). For a person the search runs after the
 * answer, in the background, so creating a note does not wait for it
 * (it waits for the index to read the new commit, about 3 s); the proposal
 * then has nobody to be told to, and is kept here for the list «recently
 * created and maybe outdated» (roadmap).
 *
 * One line per proposal in `.taflux/staleness/<yyyy-mm>.jsonl`, beside the
 * audit log and like it never in git. A proposal names a section's id and
 * title: whoever reads this log must filter by the reader's circle.
 */
export interface StalenessEntry {
  at: string;
  /** The new section, `file#section_id`. */
  similar_to: string;
  /** The older section that may be outdated. */
  candidate_section_id: string;
  reason: string;
  /** Who created the new section: the person's id, or the actor. */
  by: string;
}

/**
 * A decision on a proposal (ADR 0080): «not outdated» (dismissed) or
 * «superseded» (the edge was set). The proposal leaves the list for all.
 */
export interface StalenessSettlement {
  kind: "settled";
  at: string;
  /** The new section's id and the older one's: the proposal's key. */
  section_id: string;
  candidate_section_id: string;
  outcome: "dismissed" | "superseded";
  by: string;
}

export type StalenessLine = StalenessEntry | StalenessSettlement;

export interface StalenessLogPort {
  append(entry: StalenessLine): Promise<void>;
  /** Every line of the months from `since` on, oldest first. */
  read?(since: string): Promise<StalenessLine[]>;
}

export const STALENESS_DIR = ".taflux/staleness";

export class FileStalenessLog implements StalenessLogPort {
  /** Last write failure, for a health check; never thrown. */
  lastError: Error | undefined;

  constructor(private readonly root: string) {}

  async read(since: string): Promise<StalenessLine[]> {
    const dir = join(this.root, STALENESS_DIR);
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return [];
    }
    const out: StalenessLine[] = [];
    for (const name of names.filter((n) => /^\d{4}-\d{2}\.jsonl$/.test(n)).sort()) {
      // A month file before the month of `since` holds nothing newer.
      if (name.slice(0, 7) < since.slice(0, 7)) continue;
      for (const line of (await readFile(join(dir, name), "utf8")).split("\n")) {
        if (!line.trim()) continue;
        try {
          out.push(JSON.parse(line) as StalenessLine);
        } catch {
          // A torn last line (a crash while writing) is skipped.
        }
      }
    }
    return out;
  }

  async append(entry: StalenessLine): Promise<void> {
    try {
      const dir = join(this.root, STALENESS_DIR);
      await mkdir(dir, { recursive: true });
      await new FileAuditLog(this.root).ensureIgnoredOnce();
      await appendFile(
        join(dir, `${entry.at.slice(0, 7)}.jsonl`),
        `${JSON.stringify(entry)}\n`,
        "utf8",
      );
    } catch (err) {
      this.lastError = err instanceof Error ? err : new Error(String(err));
    }
  }
}

/** The background searches still running, for `stalenessSettled`. */
const pending = new Set<Promise<void>>();

/**
 * Runs `work` after the answer. A failure is logged and dropped: the
 * section was committed and confirmed to the person long before.
 */
export function inBackground(work: () => Promise<void>): void {
  const p = (async () => {
    try {
      await work();
    } catch (err) {
      console.error(
        `[taflux] background staleness search failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  })();
  pending.add(p);
  void p.finally(() => pending.delete(p));
}

/**
 * Resolves once every background search has ended. For tests, which must
 * not delete a repository a search still writes into.
 */
export async function stalenessSettled(): Promise<void> {
  while (pending.size > 0) await Promise.all([...pending]);
}
