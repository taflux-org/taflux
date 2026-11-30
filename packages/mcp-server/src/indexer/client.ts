import type {
  ClassifyInput,
  QueryHit,
  WithheldCount,
} from "@taflux/knowledge-store";

import type { PrecedenceTerms } from "../operations/precedence.js";
import type { ClassifyResult } from "../operations/search-index.js";
import type { IndexService } from "./port.js";

/**
 * What an endpoint asks the index service in its own container
 * (`indexer/service.ts`), over HTTP, when `TAFLUX_INDEXER_URL` is set. The
 * other ways to reach an index service: `port.ts`.
 *
 * Every question here fails closed on the endpoint's side: a count that
 * could not be fetched is "not checked", never zero; a classify that failed
 * is the most closed answer.
 */
export class IndexerClient implements IndexService {
  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly timeoutMs = 10_000,
  ) {}

  private async post(
    path: string,
    body: unknown,
    timeoutMs = this.timeoutMs,
  ): Promise<unknown> {
    const res = await fetch(new URL(path, this.url), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`index service ${path}: HTTP ${res.status}`);
    }
    return res.json();
  }

  private async get(path: string, timeoutMs = this.timeoutMs): Promise<unknown> {
    const res = await fetch(new URL(path, this.url), {
      headers: { authorization: `Bearer ${this.token}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`index service ${path}: HTTP ${res.status}`);
    }
    return res.json();
  }

  /**
   * The service fills the database on its own; an endpoint whose database
   * is not filled yet says so on its first search (IndexNotReadyError).
   */
  ready(): Promise<void> {
    return Promise.resolve();
  }

  /**
   * Nothing to wait for in this process: the service in its own container
   * reads the commit on its own (ADR 0039).
   */
  settled(): Promise<void> {
    return Promise.resolve();
  }

  /** A commit happened. Fire and forget: never delays or fails a write. */
  changed(sha: string): void {
    this.post("/changed", { sha }, 3_000).catch(() => {
      // The indexer finds the commit on its own check, every 10 s.
    });
  }

  /** «Neu einlesen»; waits for the pass (minutes on a large stock). */
  reindex(bundleId?: string): Promise<unknown> {
    return this.post("/reindex", bundleId === undefined ? {} : { bundle_id: bundleId }, 30 * 60_000);
  }

  /** «Vektoren neu berechnen»; waits for the pass. */
  reembed(bundleId?: string): Promise<unknown> {
    return this.post("/reembed", bundleId === undefined ? {} : { bundle_id: bundleId }, 6 * 60 * 60_000);
  }

  /** Starts a round over every bundle (ADR 0064); answers at once. */
  check(): Promise<unknown> {
    return this.post("/check", {}, 60_000);
  }

  checkBundle(bundleId: string): Promise<unknown> {
    return this.post("/check-bundle", { bundle_id: bundleId }, 30 * 60_000);
  }

  bundleChecks(): Promise<unknown> {
    return this.get("/checks", 10_000);
  }

  async withheld(
    space: string,
    query: string,
    limit: number | undefined,
    deliveryId: string,
  ): Promise<WithheldCount> {
    try {
      const r = (await this.post("/withheld", {
        space,
        query,
        ...(limit === undefined ? {} : { limit }),
        delivery_id: deliveryId,
      })) as Partial<WithheldCount>;
      if (typeof r.withheld !== "number" || typeof r.checked !== "boolean") {
        return { withheld: 0, checked: false };
      }
      return { withheld: r.withheld, checked: r.checked };
    } catch {
      return { withheld: 0, checked: false };
    }
  }

  async hiddenPrecedence(
    space: string,
    hits: readonly QueryHit[],
    terms: PrecedenceTerms,
    deliveryId: string,
  ): Promise<WithheldCount> {
    try {
      const r = (await this.post("/precedence", {
        space,
        hits,
        terms,
        delivery_id: deliveryId,
      })) as Partial<WithheldCount>;
      if (typeof r.withheld !== "number" || typeof r.checked !== "boolean") {
        return { withheld: 0, checked: false };
      }
      return { withheld: r.withheld, checked: r.checked };
    } catch {
      // Unreachable or refused: not checked, never "none hidden".
      return { withheld: 0, checked: false };
    }
  }

  async classify(input: ClassifyInput): Promise<ClassifyResult | undefined> {
    try {
      return (await this.post("/classify", input)) as ClassifyResult;
    } catch {
      return undefined;
    }
  }
}

/**
 * The client this process is configured for, or undefined: both
 * `TAFLUX_INDEXER_URL` and `TAFLUX_INDEXER_TOKEN`, or neither. One without
 * the other throws — half a configuration must not quietly fall back to
 * another way of reaching an index (`wiring.ts`).
 */
export function indexerClientFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): IndexerClient | undefined {
  const url = env["TAFLUX_INDEXER_URL"]?.trim();
  const token = env["TAFLUX_INDEXER_TOKEN"]?.trim();
  if (!url && !token) return undefined;
  if (!url || !token) {
    throw new Error(
      "TAFLUX_INDEXER_URL and TAFLUX_INDEXER_TOKEN go together: set both, or neither",
    );
  }
  return new IndexerClient(url, token);
}
