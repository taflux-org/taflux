import type {
  ClassifyInput,
  QueryHit,
  WithheldCount,
} from "@taflux/knowledge-store";

import type { PrecedenceTerms } from "../operations/precedence.js";
import type { ClassifyResult } from "../operations/search-index.js";

/**
 * What an endpoint needs of the index service, wherever it runs (decided
 * 2026-11-20, docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69 and Entscheid 20):
 *
 *  - in its own container, reached over HTTP (`IndexerClient`,
 *    `TAFLUX_INDEXER_URL`) — every deployment with a filtering trust space;
 *  - in the endpoint's own process (`InProcessIndexService`,
 *    `TAFLUX_INDEXER=inprocess`) — only in the most closed trust space,
 *    with that space's database alone;
 *  - in the test process (`indexer/test-harness.ts`).
 *
 * In every case the index service is the only writer of the search
 * databases; the endpoint opens its own space's database read-only. Until
 * 2026-11-20 an endpoint without an index service built and wrote its own
 * index (SQLite in memory, or its PostgreSQL database), a second way to
 * write an index next to the service's.
 *
 * Every question fails closed on the endpoint's side: a count that could
 * not be established is "not checked", never zero; a classify that failed
 * is the most closed answer (`undefined`).
 */
export interface IndexService {
  /**
   * The index is ready for reading: the first pass has run (in-process) or
   * the service is assumed to have run (HTTP; an endpoint whose database is
   * not filled yet says so on its first search, IndexNotReadyError).
   */
  ready(): Promise<void>;
  /**
   * This process committed `sha`. Never waits for the pass (since
   * 2026-11-23, ADR 0039): over HTTP the request is sent and not awaited;
   * in this process the pass is started and runs while the write answers.
   * Until then, in this process, the write answered only once its change
   * was searchable.
   */
  changed(sha: string): void | Promise<void>;
  /**
   * The passes this process asked for are done (ADR 0039). Every read of
   * the search databases waits for it first, so a reader in this process
   * finds its own process's commits, as before. Over HTTP it resolves at
   * once: the service reads a commit about 2 s later, and a reader that
   * needs its own commit asks for it (`find_sections` `commit`/`fresh`).
   */
  settled(): Promise<void>;
  /**
   * «Neu einlesen»: everything again; vectors only where the input changed.
   * With a bundle id, that bundle's notes only (ADR 0064).
   */
  reindex(bundleId?: string): Promise<unknown>;
  /** «Vektoren neu berechnen»; with a bundle id, that bundle's only (ADR 0064). */
  reembed(bundleId?: string): Promise<unknown>;
  /**
   * «Konsistenz prüfen»: since ADR 0064 a round over every bundle, started
   * now; answers `{ started, bundles }` without waiting for it.
   */
  check(): Promise<unknown>;
  /** The check of one bundle (ADR 0064); `''`: the notes outside every bundle. */
  checkBundle(bundleId: string): Promise<unknown>;
  /** When each bundle was last checked, with numbers (ADR 0064). */
  bundleChecks(): Promise<unknown>;
  withheld(
    space: string,
    query: string,
    limit: number | undefined,
    deliveryId: string,
  ): Promise<WithheldCount>;
  hiddenPrecedence(
    space: string,
    hits: readonly QueryHit[],
    terms: PrecedenceTerms,
    deliveryId: string,
  ): Promise<WithheldCount>;
  classify(input: ClassifyInput): Promise<ClassifyResult | undefined>;
  /**
   * A count the index service wrote after the endpoint stopped waiting
   * (Entscheid 24). Only the deferred way has it.
   */
  answered?(
    deliveryId: string,
    kind: "confidentiality" | "contradiction",
  ): Promise<WithheldCount | undefined>;
}
