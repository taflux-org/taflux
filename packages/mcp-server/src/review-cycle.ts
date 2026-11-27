import type {
  FileSystemPort,
  GitAuthor,
  GitPort,
  IndexPort,
} from "@taflux/knowledge-store";

import type { AuditPort } from "./audit.js";
import { reviewCycleOp, type ReviewCycleResult } from "./operations/runs.js";
import type { WriteLock } from "./write-lock.js";

/**
 * The rolling review cycle as a running thing (decided 2026-11-19,
 * docs/entwurf/pruefzyklus-und-indextakt.md#tfx-02c21e4): who starts it, when, and
 * what the audit log keeps of it. The selection itself — oldest overdue
 * first, at most `cap` open per bundle — is `selectDue`.
 *
 * Started by the editor's server, once a day, under the same write lock as
 * every save of a person (ADR 0006). Not by a cron service of its own (one
 * more process with write access to the folder), not by the index service
 * (it only reads, ADR 0007). Until 2026-11-19 nothing started it at all:
 * `reviewCycleOp` ran only when the demo was generated.
 */

export interface ReviewCycleSettings {
  enabled: boolean;
  /** Local time of the server, «HH:MM» (TZ decides the zone). */
  at: string;
  /** Upper bound of the open cycle backlog per bundle. */
  cap: number;
}

export const REVIEW_CYCLE_DEFAULTS: ReviewCycleSettings = {
  enabled: false,
  at: "03:00",
  cap: 10,
};

/**
 * From the environment. A wrong value stops the start rather than being
 * ignored: a cycle that silently does not run looks exactly like one that
 * finds nothing due.
 */
export function reviewCycleSettings(
  env: NodeJS.ProcessEnv = process.env,
): ReviewCycleSettings {
  const raw = env["TAFLUX_REVIEW_CYCLE"]?.trim().toLowerCase();
  if (raw !== undefined && raw !== "" && raw !== "on" && raw !== "off") {
    throw new Error(
      `TAFLUX_REVIEW_CYCLE must be "on" or "off", not "${env["TAFLUX_REVIEW_CYCLE"]}"`,
    );
  }
  const at = env["TAFLUX_REVIEW_CYCLE_AT"]?.trim() || REVIEW_CYCLE_DEFAULTS.at;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) {
    throw new Error(
      `TAFLUX_REVIEW_CYCLE_AT must be a time «HH:MM» (00:00 to 23:59), not "${at}"`,
    );
  }
  const capRaw = env["TAFLUX_REVIEW_CYCLE_CAP"]?.trim();
  const cap = capRaw ? Number(capRaw) : REVIEW_CYCLE_DEFAULTS.cap;
  if (!Number.isInteger(cap) || cap < 1) {
    throw new Error(
      `TAFLUX_REVIEW_CYCLE_CAP must be a whole number of at least 1, not "${capRaw}"`,
    );
  }
  return { enabled: raw === "on", at, cap };
}

/** Milliseconds from `now` to the next «HH:MM» in the local time zone. */
export function msUntil(at: string, now: Date): number {
  const [h, m] = at.split(":").map(Number) as [number, number];
  const next = new Date(now);
  next.setHours(h, m, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}

export interface ReviewCycleDeps {
  fs: FileSystemPort;
  git: GitPort;
  author: GitAuthor;
  index: IndexPort | undefined;
  audit: AuditPort;
  /**
   * The repository's write lock. Absent when the caller already holds it:
   * the tool `run_review_cycle` runs inside it (tools.ts serialises every
   * writing tool), and taking it twice in one process would wait forever.
   */
  lock?: WriteLock;
}

/**
 * One run: under the write lock, then one line in the audit log — also when
 * it reopens nothing («checked, nothing due» says something other than «did
 * not run»). Bundle paths and numbers only, no section and no text.
 */
export async function runReviewCycle(
  deps: ReviewCycleDeps,
  opts: { cap: number; dryRun?: boolean; trigger: "timer" | "tool" },
): Promise<ReviewCycleResult> {
  const run = (): Promise<ReviewCycleResult> =>
    reviewCycleOp(deps.fs, deps.git, deps.author, deps.index, {
      cap: opts.cap,
      ...(opts.dryRun ? { dry_run: true } : {}),
    });
  const result =
    opts.dryRun || !deps.lock ? await run() : await deps.lock.run(run);
  await deps.audit.append({
    kind: "review_cycle",
    at: new Date().toISOString(),
    trigger: opts.trigger,
    dry_run: Boolean(opts.dryRun),
    cap: opts.cap,
    due: result.due.length,
    reopened: result.reopened.length,
    bundles: result.bundles,
  });
  return result;
}

/**
 * The daily timer. A run missed while the server was down is not made up:
 * the next day the situation is the same, and the cap holds either way.
 * A failed run is logged and the next one is planned as usual.
 */
export function startReviewCycle(
  deps: ReviewCycleDeps,
  settings: ReviewCycleSettings,
  log: (line: string) => void = (l) => console.error(`[taflux] ${l}`),
  clock: () => Date = () => new Date(),
): { stop: () => void } {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const plan = (): void => {
    if (stopped) return;
    timer = setTimeout(
      () => {
        void runReviewCycle(deps, { cap: settings.cap, trigger: "timer" })
          .then((r) =>
            log(
              `review cycle: ${r.reopened.length} reopened, ${r.due.length} overdue`,
            ),
          )
          .catch((err) => log(`review cycle failed: ${String(err)}`))
          .finally(plan);
      },
      msUntil(settings.at, clock()),
    );
    timer.unref();
  };
  plan();
  return {
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
