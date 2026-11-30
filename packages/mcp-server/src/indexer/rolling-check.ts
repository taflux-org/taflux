import type { Indexer } from "./indexer.js";

/**
 * The rolling check (ADR 0064, docs/entwurf/rollierende-konsistenzpruefung.md): one
 * bundle at a time, the one never checked or checked longest ago, spread so
 * that a round over every bundle takes the cycle (default 7 days; at 1 000
 * bundles one about every 10 minutes). A round started by hand
 * (`startRound`, «Konsistenz prüfen») checks every bundle one after
 * another, a second apart; then the spread goes on.
 *
 * Runs in the index service's container (service.ts) and in an endpoint
 * that runs the index service in its own process (wiring.ts): without it
 * there, no bundle of such an installation would ever be checked. The
 * timers do not keep the process alive.
 */

/** The shortest wait between two checks of the spread (ADR 0064). */
export const CHECK_MIN_GAP_MS = 60_000;

export const DEFAULT_CHECK_CYCLE_DAYS = 7;

export interface RollingCheck {
  /** Every bundle now, one after another; the number of units. */
  startRound(): Promise<number>;
  stop(): void;
}

type Checker = Pick<Indexer, "checkUnits" | "nextCheckUnit" | "checkBundle">;

export function startRollingCheck(
  indexer: Checker,
  opts: { cycleDays: number; log: (line: string) => void; firstAfterMs?: number },
): RollingCheck {
  const cycleMs = opts.cycleDays * 24 * 60 * 60_000;
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  let busy = false;
  const round: string[] = [];
  const next = (delay: number): void => {
    if (stopped || cycleMs <= 0) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void run(), delay);
    timer.unref();
  };
  const run = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    let units = 1;
    try {
      const queued = round.shift();
      const due = queued === undefined ? await indexer.nextCheckUnit() : undefined;
      if (due) units = due.units;
      const id = queued ?? due?.unit.bundle_id;
      if (id !== undefined) {
        const r = await indexer.checkBundle(id);
        const differ =
          r.spaces.reduce((n, x) => n + x.differing_notes, 0) + (r.directory?.differing_notes ?? 0);
        if (differ > 0 || r.doubled_ids > 0) {
          opts.log(
            `check of bundle ${r.path || "(outside bundles)"}: ${differ} note(s) differ` +
              (r.directory?.repaired ? `, ${r.directory.repaired} read again in the directory` : "") +
              `; ${r.doubled_ids} doubled id(s)`,
          );
        }
      }
    } catch (err) {
      opts.log(`check failed: ${String(err)}`);
    } finally {
      busy = false;
      next(round.length > 0 ? 1_000 : Math.max(CHECK_MIN_GAP_MS, cycleMs / Math.max(1, units)));
    }
  };
  // Not at once: the first pass runs at the start.
  next(opts.firstAfterMs ?? CHECK_MIN_GAP_MS);
  return {
    async startRound() {
      const units = await indexer.checkUnits();
      round.splice(0, round.length, ...units.map((u) => u.bundle_id));
      if (!busy) next(0);
      return units.length;
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}

/**
 * `TAFLUX_INDEXER_CHECK_CYCLE_DAYS`: days per round, 0 for off; unset is
 * the default. Fail loud on anything else: a typo must not switch the
 * check off unseen.
 */
export function checkCycleDaysFromEnv(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env["TAFLUX_INDEXER_CHECK_CYCLE_DAYS"]?.trim();
  if (raw === undefined || raw === "") return DEFAULT_CHECK_CYCLE_DAYS;
  const days = Number(raw);
  if (!Number.isFinite(days) || days < 0) {
    throw new Error(`TAFLUX_INDEXER_CHECK_CYCLE_DAYS "${raw}" unreadable: a number of days, 0 for off`);
  }
  return days;
}
