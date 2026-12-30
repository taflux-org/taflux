import { appendFile, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  OPERATIONAL_NOTICES,
  type OperationalNoticeReason,
  type OperationalNoticeSeverity,
} from "@taflux/knowledge-store";

/**
 * Operational notices (ADR 0065).
 *
 * WHO writes: every process that works on a repository — the server of
 * each endpoint (the git adapter: commits through git's index) and the
 * index service (the rolling check). WHAT: one line per notice in
 * `.taflux/meldungen/<date>.jsonl` under the repository, at most one line
 * per notice and process per hour, carrying how often it happened since the
 * last line, so the file does not grow with every commit. WHO reads: the
 * server, for the admins (`list_operational_notices`), summed per notice.
 * Kept 90 days. Never in git; never sent anywhere: the
 * admin reads the report and passes it on himself.
 *
 * Never fatal: the write it is about goes on. A notice that cannot be
 * written (full disk) stays in memory and is tried again every minute, as
 * long as the process runs (ADR 0113, point 7).
 */

export const OPERATIONAL_NOTICES_DIR = ".taflux/meldungen";
export const OPERATIONAL_NOTICES_DONE_FILE = "erledigt.json";
/** One line per notice and process at most this often. */
export const OPERATIONAL_NOTICE_LINE_EVERY_MS = 60 * 60_000;
export const OPERATIONAL_NOTICES_KEEP_DAYS = 90;
/** How soon a line that could not be written is tried again. */
export const OPERATIONAL_NOTICE_RETRY_MS = 60_000;
/** Examples kept per notice when summing. */
export const OPERATIONAL_NOTICE_EXAMPLES = 5;

/** One line of the file. */
export interface OperationalNoticeLine {
  reason: OperationalNoticeReason;
  at: string;
  /** How often it happened since this process's last line for it. */
  count: number;
  params: Record<string, string | number>;
  /** A repository path the notice is about; shown only where readable. */
  path?: string;
}

interface Pending {
  count: number;
  params: Record<string, string | number>;
  path?: string;
  lastLine: number;
}

export class OperationalNoticeRecorder {
  private readonly pending = new Map<OperationalNoticeReason, Pending>();
  private timer: NodeJS.Timeout | undefined;
  private excluded = false;
  private writing: Promise<void> = Promise.resolve();
  /** Lines not in the file yet, oldest first; at most one per notice and hour. */
  private readonly unwritten: OperationalNoticeLine[] = [];
  private retry: NodeJS.Timeout | undefined;

  constructor(
    private readonly root: string,
    private readonly now: () => number,
  ) {}

  note(reason: OperationalNoticeReason, params: Record<string, string | number> = {}, path?: string): void {
    const p = this.pending.get(reason) ?? { count: 0, params, lastLine: -Infinity };
    p.count += 1;
    p.params = params;
    if (path !== undefined) p.path = path;
    else delete p.path;
    this.pending.set(reason, p);
    if (this.now() - p.lastLine >= OPERATIONAL_NOTICE_LINE_EVERY_MS) {
      this.write(this.take(reason));
    } else if (!this.timer) {
      // The rest of the hour's count goes out with the next line, or here.
      this.timer = setTimeout(() => {
        this.timer = undefined;
        void this.flush();
      }, OPERATIONAL_NOTICE_LINE_EVERY_MS);
      this.timer.unref();
    }
  }

  /** Writes every count not written yet (tests, and the hourly timer). */
  async flush(): Promise<void> {
    for (const reason of [...this.pending.keys()]) this.write(this.take(reason));
    await this.writing;
  }

  /**
   * The line for what is counted now, taken at once: the writing happens
   * later, and a note in between belongs to the next line. Until it was
   * taken here (found by the test) the first line of a notice
   * carried the notes that came while it was being written.
   */
  private take(reason: OperationalNoticeReason): OperationalNoticeLine | undefined {
    const p = this.pending.get(reason);
    if (!p || p.count === 0) return undefined;
    const line: OperationalNoticeLine = {
      reason,
      at: new Date(this.now()).toISOString(),
      count: p.count,
      params: p.params,
      ...(p.path !== undefined ? { path: p.path } : {}),
    };
    p.count = 0;
    p.lastLine = this.now();
    return line;
  }

  /**
   * Appends the line, one after another; never fails the caller. What cannot
   * be written stays in `unwritten`, with the time it happened.
   */
  private write(line: OperationalNoticeLine | undefined): void {
    if (line) this.unwritten.push(line);
    this.writing = this.writing.then(async () => {
      try {
        for (let next = this.unwritten[0]; next; next = this.unwritten[0]) {
          const dir = join(this.root, OPERATIONAL_NOTICES_DIR);
          await mkdir(dir, { recursive: true });
          await this.ensureExcluded();
          await appendFile(join(dir, `${next.at.slice(0, 10)}.jsonl`), `${JSON.stringify(next)}\n`, "utf8");
          this.unwritten.shift();
        }
      } catch {
        // Never fatal (see above).
        this.retry ??= setTimeout(() => {
          this.retry = undefined;
          this.write(undefined);
        }, OPERATIONAL_NOTICE_RETRY_MS);
        this.retry.unref();
      }
    });
  }

  /**
   * `.taflux/` must not show in `git status`: in `.git/info/exclude`, which
   * is no file of the working tree, unless `.gitignore` names it already
   * (the audit log adds it there, audit.ts). A commit by hand with `git add
   * -A` would otherwise take the notices along.
   */
  private async ensureExcluded(): Promise<void> {
    if (this.excluded) return;
    this.excluded = true;
    const named = /^\/?\.taflux\/?$/m;
    try {
      if (named.test(await readFile(join(this.root, ".gitignore"), "utf8"))) return;
    } catch {
      // no .gitignore
    }
    try {
      if (!(await stat(join(this.root, ".git"))).isDirectory()) return;
      const file = join(this.root, ".git", "info", "exclude");
      let current = "";
      try {
        current = await readFile(file, "utf8");
      } catch {
        await mkdir(join(this.root, ".git", "info"), { recursive: true });
      }
      if (named.test(current)) return;
      const sep = current === "" || current.endsWith("\n") ? "" : "\n";
      await writeFile(file, `${current}${sep}# taflux operational data, never versioned\n.taflux/\n`, "utf8");
    } catch {
      // Best effort, like the notice itself.
    }
  }
}

const recorders = new Map<string, OperationalNoticeRecorder>();

/**
 * The recorder of a repository in this process. `now` only for tests; the
 * first call for a root decides it.
 */
export function operationalNoticesFor(root: string, now: () => number = Date.now): OperationalNoticeRecorder {
  let r = recorders.get(root);
  if (!r) {
    r = new OperationalNoticeRecorder(root, now);
    recorders.set(root, r);
  }
  return r;
}

/** One notice, summed over every line of the kept days. */
export interface OperationalNoticeSummary {
  reason: OperationalNoticeReason;
  severity: OperationalNoticeSeverity;
  first_at: string;
  last_at: string;
  count: number;
  /** Marked done at, by an admin; the notice is open again if it came after. */
  done_at?: string;
  open: boolean;
  /** The latest lines, newest first. */
  examples: OperationalNoticeLine[];
}

/**
 * Every notice of the last `OPERATIONAL_NOTICES_KEEP_DAYS` days, summed; files older
 * than that are removed. Errors before hints before the knowledge base,
 * then the newest first.
 */
export async function readOperationalNotices(
  root: string,
  now: number = Date.now(),
): Promise<OperationalNoticeSummary[]> {
  const dir = join(root, OPERATIONAL_NOTICES_DIR);
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const oldest = new Date(now - OPERATIONAL_NOTICES_KEEP_DAYS * 24 * 60 * 60_000).toISOString().slice(0, 10);
  const lines: OperationalNoticeLine[] = [];
  for (const name of names.filter((n) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(n)).sort()) {
    if (name.slice(0, 10) < oldest) {
      await rm(join(dir, name), { force: true }).catch(() => undefined);
      continue;
    }
    const text = await readFile(join(dir, name), "utf8").catch(() => "");
    for (const raw of text.split("\n")) {
      if (raw.trim() === "") continue;
      try {
        const l = JSON.parse(raw) as OperationalNoticeLine;
        // A notice this build does not know (a newer process) is left out.
        if (l && typeof l.reason === "string" && l.reason in OPERATIONAL_NOTICES) lines.push(l);
      } catch {
        // A line cut off by a crash: skipped.
      }
    }
  }
  const done = await readDone(root);
  const by = new Map<OperationalNoticeReason, OperationalNoticeLine[]>();
  for (const l of lines) by.set(l.reason, [...(by.get(l.reason) ?? []), l]);
  const order = { error: 0, hint: 1, knowledge: 2 } as const;
  return [...by.entries()]
    .map(([reason, ls]): OperationalNoticeSummary => {
      const sorted = [...ls].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
      // biome-ignore lint/style/noNonNullAssertion: each group of by has at least one line.
      const last = sorted[0]!.at;
      const doneAt = done[reason];
      return {
        reason,
        severity: OPERATIONAL_NOTICES[reason].severity,
        // biome-ignore lint/style/noNonNullAssertion: each group of by has at least one line.
        first_at: sorted.at(-1)!.at,
        last_at: last,
        count: ls.reduce((n, l) => n + l.count, 0),
        ...(doneAt ? { done_at: doneAt } : {}),
        open: !doneAt || last > doneAt,
        examples: sorted.slice(0, OPERATIONAL_NOTICE_EXAMPLES),
      };
    })
    .sort((a, b) => order[a.severity] - order[b.severity] || (a.last_at < b.last_at ? 1 : -1));
}

async function readDone(root: string): Promise<Partial<Record<OperationalNoticeReason, string>>> {
  try {
    const v = JSON.parse(
      await readFile(join(root, OPERATIONAL_NOTICES_DIR, OPERATIONAL_NOTICES_DONE_FILE), "utf8"),
    ) as unknown;
    return v && typeof v === "object" ? (v as Partial<Record<OperationalNoticeReason, string>>) : {};
  } catch {
    return {};
  }
}

/**
 * «Erledigt» (ADR 0065): the time only, no person (the audit log keeps
 * roles, not persons). The notice is open again once it comes after this.
 */
export async function markOperationalNoticeDone(
  root: string,
  reason: OperationalNoticeReason,
  at: string,
): Promise<void> {
  const done = await readDone(root);
  done[reason] = at;
  await mkdir(join(root, OPERATIONAL_NOTICES_DIR), { recursive: true });
  await writeFile(
    join(root, OPERATIONAL_NOTICES_DIR, OPERATIONAL_NOTICES_DONE_FILE),
    `${JSON.stringify(done, null, 2)}\n`,
    "utf8",
  );
}
