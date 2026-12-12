import { appendFile, mkdir } from "node:fs/promises";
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

export interface StalenessLogPort {
  append(entry: StalenessEntry): Promise<void>;
}

export const STALENESS_DIR = ".taflux/staleness";

export class FileStalenessLog implements StalenessLogPort {
  /** Last write failure, for a health check; never thrown. */
  lastError: Error | undefined;

  constructor(private readonly root: string) {}

  async append(entry: StalenessEntry): Promise<void> {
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
