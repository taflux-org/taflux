import { appendFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * The audit log (§Punkt 9): `.taflux/audit/<date>.jsonl` under the bundle
 * root, append-only, one JSON object per line.
 *
 * What goes in: only what Git does not already hold and somebody has a
 * concrete question about (ADR 0112): refusals, exports, exceptions shown,
 * runs of the review cycle. No search and nothing about its answer.
 *
 * - Not in Git: it is operational data, never indexed, and added to
 *   `.gitignore` on first write.
 * - Never fatal: write failures are kept in `lastError` instead of failing
 *   the call, so the log is best-effort and no complete proof.
 * - Roles, not persons: only profile and space are recorded, never who asked.
 *   Who changed what goes, only when `schema/repo.md` asks for it, into a
 *   log of its own with a retention (FilePersonAuditLog below).
 */

/** One log line, discriminated by `kind`. */
export type AuditEntry =
  | ExceptionShown
  | {
      /**
       * A refusal of the decision point (`authorize()`, ADR 0021): which
       * tool, why, on which endpoint. No person (see above), no content:
       * `params` are the names the reason carries (a path, a section id).
       */
      kind: "refusal";
      at: string;
      tool: string;
      actor: "human" | "agent";
      profile: string;
      space: string;
      reason: string;
      params?: Record<string, string>;
    }
  | {
      /** An OKF export (`taflux export`): a copy for in-house use (ADR 0098). */
      kind: "export";
      at: string;
      bundle: string;
      space: string;
      files: number;
      omitted_files: number;
      plain: boolean;
      /** `--links`: what was done with links to sections not exported. */
      links: "keep" | "remove";
    }
  | {
      /**
       * One run of the rolling review cycle (review-cycle.ts),
       * also a run that reopened nothing. Bundle paths and numbers only.
       */
      kind: "review_cycle";
      at: string;
      trigger: "timer" | "tool";
      dry_run: boolean;
      cap: number;
      due: number;
      reopened: number;
      bundles: {
        bundle: string;
        open: number;
        due: number;
        selected: number;
      }[];
    };

export interface AuditPort {
  append(entry: AuditEntry): Promise<void>;
}

/**
 * A request for an exception shown to whoever may approve it (ADR 0047,
 * point 4): the one place where the server shows a section of a bundle the
 * person may not read, so each showing is recorded. Without the person
 * (roles, not persons, see above): which section, to which rule, when. Who
 * saw it goes into the person log, when `schema/repo.md` asks for it
 * (`PersonExceptionShown`).
 */
export type ExceptionShown = {
  kind: "exception_shown";
  at: string;
  /** The exception, `taflux://bnd_…/sec-…`. */
  exception: string;
  /** The rule, `taflux://bnd_…/sec-…`. */
  target: string;
  profile: string;
  space: string;
};

/** The directory, relative to the bundle root. Also the .gitignore entry. */
export const AUDIT_DIR = ".taflux/audit";

/** `<root>/.taflux/audit/YYYY-MM-DD.jsonl` for the entry's own timestamp. */
export function auditPathFor(root: string, iso: string): string {
  const day = iso.slice(0, 10);
  return join(root, AUDIT_DIR, `${day}.jsonl`);
}

export class FileAuditLog implements AuditPort {
  /** Last write failure, for a health check; never thrown. */
  lastError: Error | undefined;
  private ignored = false;

  constructor(private readonly root: string) {}

  async append(entry: AuditEntry): Promise<void> {
    try {
      const path = auditPathFor(this.root, entry.at);
      await mkdir(join(this.root, AUDIT_DIR), { recursive: true });
      await this.ensureIgnored();
      // One O_APPEND write per line is atomic enough for concurrent
      // endpoints on one host, and avoids locks that could block a call.
      await appendFile(path, `${JSON.stringify(entry)}\n`, "utf8");
    } catch (err) {
      this.lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  /** The same, for the person log (FilePersonAuditLog). */
  async ensureIgnoredOnce(): Promise<void> {
    await this.ensureIgnored();
  }

  /**
   * Adds `.taflux/` to `.gitignore` once per process, so the log is not
   * committed by accident.
   */
  private async ensureIgnored(): Promise<void> {
    if (this.ignored) return;
    this.ignored = true;
    const path = join(this.root, ".gitignore");
    let current = "";
    try {
      current = await readFile(path, "utf8");
    } catch {
      current = "";
    }
    if (/^\.taflux\/?$/m.test(current)) return;
    const sep = current === "" || current.endsWith("\n") ? "" : "\n";
    await writeFile(
      path,
      `${current}${sep}# taflux operations log — not knowledge, never versioned\n.taflux/\n`,
      "utf8",
    );
  }
}

/**
 * Who changed what: only when `schema/repo.md` says
 * `audit_person: changes`, only for writes, never for searches.
 *
 * Kept apart from the log above, in `.taflux/audit/person/<date>.jsonl`:
 * these lines name a person and are deleted after
 * `audit_person_retention_months` (default 12), while the lines above have
 * no such limit.
 */
export interface PersonChange {
  kind: "change";
  at: string;
  /** The person's id from the sign-in (a pseudonym at most IdPs). */
  person: string;
  actor: "human" | "agent";
  /** What the app says of itself (MCP clientInfo.name); not proof. */
  client?: string;
  tool: string;
  /** HEAD after the write, when there is one. */
  commit?: string;
}

/**
 * A refusal of the decision point for this person (ADR 0021), only with
 * `audit_person: changes`, like her changes. Without the path: which tool
 * and why is what an audit asks; the line in the log above has the rest.
 */
export interface PersonRefusal {
  kind: "refusal";
  at: string;
  person: string;
  actor: "human" | "agent";
  tool: string;
  reason: string;
}

/** The same showing for this person, only with `audit_person: changes`. */
export type PersonExceptionShown = {
  kind: "exception_shown";
  at: string;
  person: string;
  exception: string;
  target: string;
};

export interface PersonAuditPort {
  append(entry: PersonChange | PersonRefusal | PersonExceptionShown, retentionMonths: number): Promise<void>;
}

export const PERSON_AUDIT_DIR = join(AUDIT_DIR, "person");

export class FilePersonAuditLog implements PersonAuditPort {
  /** Last write failure, for a health check; never thrown. */
  lastError: Error | undefined;
  private lastPrune = "";

  constructor(private readonly root: string) {}

  async append(entry: PersonChange | PersonRefusal | PersonExceptionShown, retentionMonths: number): Promise<void> {
    try {
      const dir = join(this.root, PERSON_AUDIT_DIR);
      await mkdir(dir, { recursive: true });
      // `.taflux/` is ignored by git (FileAuditLog.ensureIgnored); repeated
      // here so this log never lands in git even if the other was never
      // written.
      await new FileAuditLog(this.root).ensureIgnoredOnce();
      await appendFile(join(dir, `${entry.at.slice(0, 10)}.jsonl`), `${JSON.stringify(entry)}\n`, "utf8");
      await this.prune(entry.at, retentionMonths);
    } catch (err) {
      this.lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  /**
   * Deletes day files older than the retention, at most once a day per
   * process. A file is deleted when its whole day lies before the cutoff.
   */
  private async prune(nowIso: string, months: number): Promise<void> {
    const today = nowIso.slice(0, 10);
    if (this.lastPrune === today) return;
    this.lastPrune = today;
    const cutoff = personRetentionCutoff(new Date(nowIso), months);
    const dir = join(this.root, PERSON_AUDIT_DIR);
    for (const name of await readdir(dir)) {
      const m = /^(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(name);
      // biome-ignore lint/style/noNonNullAssertion: group 1 of the pattern is not optional, so a match always has it.
      if (m && m[1]! < cutoff) await rm(join(dir, name), { force: true });
    }
  }
}

/** The first day that is still kept: today minus `months` calendar months. */
export function personRetentionCutoff(now: Date, months: number): string {
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1));
  // The same day of that month, or its last day (31 March → 28 February).
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(now.getUTCDate(), last));
  return first.toISOString().slice(0, 10);
}

/** Records nothing; for tests and endpoints without a log. */
export class NullAuditLog implements AuditPort {
  async append(): Promise<void> {
    // Intentionally empty.
  }
}
