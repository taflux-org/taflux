import type {
  ClassifyInput,
  QueryHit,
  WithheldCount,
} from "@taflux/knowledge-store";

import type { PrecedenceTerms } from "../operations/precedence.js";
import type { ClassifyResult } from "../operations/search-index.js";
import type { Indexer } from "./indexer.js";
import type { IndexService } from "./port.js";
import { PassQueue } from "./pass-queue.js";
import { startRollingCheck, type RollingCheck } from "./rolling-check.js";

/**
 * The index service in the endpoint's own process (decided 2026-11-20,
 * Entscheid 20 of docs/entwurf/cloud-endpunkt-und-verzeichnis.md).
 *
 * WHO: an endpoint of the most closed trust space without Compose — the
 * local agent over stdio, the editor while developing — and every test.
 * WHAT: the same `Indexer` the container runs, called directly instead of
 * over HTTP. WHEN: a first pass before the first read (`ready`), then one
 * pass after every commit of this process, before the write answers
 * (`changed`), and the service's own check every 10 s for commits of other
 * processes (`startPolling`). Since 2026-11-23 (ADR 0039) the pass after a
 * commit runs while the write answers; every read of the index waits for
 * it (`settled`). Until then the write answered only after it.
 *
 * Why only there: the process holds a database role that may write. In the
 * most closed space it can read every file anyway; the only database it
 * gets is its own space's (`wiring.ts` refuses anything else). Writing the
 * database of a filtering space from here would let a process taken over
 * by an injected instruction put secret sections where the cloud reads
 * them — that stays with the separate container (ADR 0007).
 */
export class InProcessIndexService implements IndexService {
  private first: Promise<void> | undefined;
  private timer: NodeJS.Timeout | undefined;
  private readonly queue: PassQueue;
  private rolling: RollingCheck | undefined;

  constructor(private readonly indexer: Indexer) {
    this.queue = new PassQueue(() => this.indexer.sync());
  }

  ready(): Promise<void> {
    if (!this.first) {
      this.first = this.indexer.sync().then(
        () => undefined,
        (err: unknown) => {
          // Retried on the next read, e.g. after the embedding model came up.
          this.first = undefined;
          throw err;
        },
      );
    }
    return this.first;
  }

  changed(_sha: string): void {
    // The commit is in git whatever happens here; a pass that fails is
    // repeated by the next commit or the 10 s check. Not awaited (ADR
    // 0038): the next read waits for it.
    this.queue.kick();
  }

  settled(): Promise<void> {
    return this.queue.settled();
  }

  reindex(bundleId?: string): Promise<unknown> {
    return this.indexer.sync(bundleId === undefined ? { full: true } : { bundles: [bundleId] });
  }

  reembed(bundleId?: string): Promise<unknown> {
    return this.indexer.reembed(bundleId);
  }

  /** A round over every bundle now (ADR 0064), in the background. */
  async check(): Promise<unknown> {
    await this.settled();
    if (!this.rolling) {
      // Rolling check switched off: the round runs once, unawaited.
      const units = await this.indexer.checkUnits();
      void (async () => {
        for (const u of units) await this.indexer.checkBundle(u.bundle_id).catch(() => undefined);
      })();
      return { started: true, bundles: units.length };
    }
    return { started: true, bundles: await this.rolling.startRound() };
  }

  async checkBundle(bundleId: string): Promise<unknown> {
    await this.settled();
    return this.indexer.checkBundle(bundleId);
  }

  bundleChecks(): Promise<unknown> {
    return this.indexer.bundleChecks().then((checks) => ({ checks }));
  }

  /** The rolling check in this process (ADR 0064); 0 days: off. */
  startRollingCheck(cycleDays: number): void {
    if (this.rolling || cycleDays <= 0) return;
    this.rolling = startRollingCheck(this.indexer, {
      cycleDays,
      log: (l) => console.error(`[taflux-indexer] ${l}`),
    });
  }

  async withheld(
    space: string,
    query: string,
    limit: number | undefined,
    deliveryId: string,
  ): Promise<WithheldCount> {
    await this.settled();
    return this.indexer.withheld(space, query, limit, deliveryId);
  }

  async hiddenPrecedence(
    space: string,
    hits: readonly QueryHit[],
    terms: PrecedenceTerms,
    deliveryId: string,
  ): Promise<WithheldCount> {
    await this.settled();
    return this.indexer.hiddenPrecedence(space, hits, terms, deliveryId);
  }

  async classify(input: ClassifyInput): Promise<ClassifyResult | undefined> {
    try {
      await this.settled();
      return await this.indexer.classify(input);
    } catch {
      return undefined;
    }
  }

  /**
   * Checks git for commits of other processes every `everyMs` (the editor
   * beside the local agent, `taflux-expire-quarantine`). The timer does not
   * keep the process alive.
   */
  startPolling(everyMs: number): void {
    if (this.timer || everyMs <= 0) return;
    let busy = false;
    this.timer = setInterval(() => {
      if (busy) return;
      busy = true;
      this.indexer
        .sync()
        .catch(() => undefined)
        .finally(() => {
          busy = false;
        });
    }, everyMs);
    this.timer.unref();
  }

  async close(): Promise<void> {
    this.rolling?.stop();
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    // A pass still running would write into a closed pool.
    await this.settled();
    await this.indexer.close();
  }
}
