import { appendFile, mkdir, open, stat } from "node:fs/promises";
import { dirname } from "node:path";

import pg from "pg";

import type {
  ClassifyInput,
  QueryHit,
  WithheldCount,
} from "@taflux/knowledge-store";
import type { PostgresVecIndex } from "@taflux/retrieval";

import type { PrecedenceTerms } from "../operations/precedence.js";
import type { ClassifyResult } from "../operations/search-index.js";
import type { Indexer } from "./indexer.js";
import type { IndexService } from "./port.js";
import { COUNTS_TIMEOUT_MS, isRemoteSource } from "../inbox/transfer.js";

/**
 * Counting what a filtering endpoint withheld, without a call inward
 * (Entscheid 24; docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-9a4acd9; the user's proposal, worked out).
 *
 * WHO does WHAT, WHEN, WHERE:
 *  1. The endpoint of a filtering space (the cloud) answers a search and
 *     appends one line per question to its own request log
 *     (`count-requests.jsonl`, outside; from step 11 in `/state`).
 *  2. The index service, inside, reads that log every 0.5 s
 *     (`CountAnswerer`), counts in the closed database, writes the ids into
 *     the audit log inside, and writes ONLY the numbers into the table
 *     `delivery_omissions` of the filtering space's own database.
 *  3. The endpoint waits at most 2 s for that row in its own database
 *     (`DeferredCountService`). Found: the model sees what `disclosure`
 *     allows, as before. Not found: «not checked»; a human sees the number
 *     later with `get_delivery_status`.
 *
 * The endpoint does not ask the index service over HTTP for each count:
 * that would be a call from the cloud into the closed area, which
 * Entscheid 15 rules out.
 */

export const COUNT_REQUESTS_FILE = "count-requests.jsonl";

/** One line of the request log. Written by the endpoint, read inside. */
export interface CountRequest {
  delivery_id: string;
  kind: "confidentiality" | "contradiction";
  space: string;
  at: string;
  /** confidentiality */
  query?: string;
  limit?: number;
  /** contradiction: only what `precedenceFor` needs of a hit. */
  hits?: { file: string; section_id: string; state: { validity: string } }[];
  terms?: PrecedenceTerms;
}

/** How long the endpoint waits for the count (Entscheid 24). */
export const COUNT_WAIT_MS = 2_000;
/** How often the index service reads the request logs. */
export const COUNT_POLL_MS = 500;

/**
 * The index service as a filtering endpoint sees it: nothing it can call.
 * It announces nothing (the service finds commits by looking), rebuilds
 * nothing, classifies nothing (fail closed: `undefined` is the most closed
 * answer), and gets its counts the deferred way.
 */
export class DeferredCountService implements IndexService {
  private pool: pg.Pool | undefined;

  constructor(
    private readonly opts: {
      /** The endpoint's own request log. */
      requestFile: string;
      /**
       * The endpoint's own database, read-only. A function where it is
       * known only once the database exists (the test harness).
       */
      ownUrl: string | (() => string) | undefined;
      waitMs?: number;
      /** How often the endpoint looks for its row while waiting. */
      lookMs?: number;
      /** Tests only: the harness's first pass, and its pass after a commit. */
      ready?: () => Promise<void>;
      changed?: (sha: string) => void | Promise<void>;
      /** Tests only: the harness's passes after commits are done (ADR 0039). */
      settled?: () => Promise<void>;
    },
  ) {}

  private db(): pg.Pool {
    if (!this.pool) {
      const url =
        typeof this.opts.ownUrl === "function" ? this.opts.ownUrl() : this.opts.ownUrl;
      if (url === undefined) throw new Error("no database at this endpoint");
      this.pool = new pg.Pool({ connectionString: url, max: 2 });
      this.pool.on("error", () => undefined);
    }
    return this.pool;
  }

  ready(): Promise<void> {
    return this.opts.ready ? this.opts.ready() : Promise.resolve();
  }

  settled(): Promise<void> {
    // In the deployment nothing to wait for in this process (ADR 0039).
    return this.opts.settled ? this.opts.settled() : Promise.resolve();
  }

  changed(sha: string): void | Promise<void> {
    // In the deployment nothing to call: the index service checks every
    // 10 s on its own. (The test harness reads at once.)
    return this.opts.changed?.(sha);
  }

  reindex(): Promise<unknown> {
    return Promise.reject(
      new Error(
        "«neu einlesen» is not available at an endpoint of a filtering trust " +
          "space: it may not call into the closed area. Ask in the editor.",
      ),
    );
  }

  reembed(): Promise<unknown> {
    return this.reindex();
  }

  checkBundle(): Promise<unknown> {
    return this.check();
  }

  bundleChecks(): Promise<unknown> {
    return this.check();
  }

  check(): Promise<unknown> {
    return Promise.reject(
      new Error(
        "«Konsistenz prüfen» is not available at an endpoint of a filtering " +
          "trust space: it may not call into the closed area. Ask in the editor.",
      ),
    );
  }

  async classify(_input: ClassifyInput): Promise<ClassifyResult | undefined> {
    // The closed database is needed for this, and it is out of reach here.
    return undefined;
  }

  async withheld(
    space: string,
    query: string,
    limit: number | undefined,
    deliveryId: string,
  ): Promise<WithheldCount> {
    return this.ask({
      delivery_id: deliveryId,
      kind: "confidentiality",
      space,
      at: new Date().toISOString(),
      query,
      ...(limit === undefined ? {} : { limit }),
    });
  }

  async hiddenPrecedence(
    space: string,
    hits: readonly QueryHit[],
    terms: PrecedenceTerms,
    deliveryId: string,
  ): Promise<WithheldCount> {
    return this.ask({
      delivery_id: deliveryId,
      kind: "contradiction",
      space,
      at: new Date().toISOString(),
      hits: hits.map((h) => ({
        file: h.file,
        section_id: h.section_id,
        state: { validity: h.state.validity },
      })),
      terms,
    });
  }

  /** The count the service wrote later, for `get_delivery_status`. */
  async answered(
    deliveryId: string,
    kind: "confidentiality" | "contradiction",
  ): Promise<WithheldCount | undefined> {
    try {
      const res = await this.db().query(
        "SELECT withheld, checked FROM delivery_omissions WHERE delivery_id = $1 AND kind = $2",
        [deliveryId, kind],
      );
      const row = res.rows[0] as { withheld: number; checked: boolean } | undefined;
      return row ? { withheld: row.withheld, checked: row.checked } : undefined;
    } catch {
      return undefined;
    }
  }

  private async ask(req: CountRequest): Promise<WithheldCount> {
    const unknown: WithheldCount = { withheld: 0, checked: false };
    // An endpoint that only writes has no database to wait in.
    if (this.opts.ownUrl === undefined) return unknown;
    try {
      // Tests: the count is answered from the databases, after the passes
      // of this process's commits (ADR 0039).
      await this.settled();
      await mkdir(dirname(this.opts.requestFile), { recursive: true });
      await appendFile(this.opts.requestFile, `${JSON.stringify(req)}\n`);
    } catch {
      return unknown;
    }
    const until = Date.now() + (this.opts.waitMs ?? COUNT_WAIT_MS);
    const look = this.opts.lookMs ?? 100;
    for (;;) {
      const r = await this.answered(req.delivery_id, req.kind);
      if (r) return r;
      if (Date.now() >= until) return unknown;
      await new Promise((res) => setTimeout(res, look));
    }
  }

  async close(): Promise<void> {
    await this.pool?.end().catch(() => undefined);
  }
}

/**
 * The index service's side: reads the request log of each filtering space
 * and answers it. The log was written outside, by a side trusted less: every
 * line is checked for shape and size, and a hit the space does not hold is
 * dropped (`Indexer.hiddenPrecedence`), so the count cannot be used to ask
 * about sections the space does not admit.
 */
/**
 * Where the index service reads the count requests of one filtering space:
 * a file on this machine (Compose on one host), or the cloud endpoint's
 * `GET /counts/requests` with the token the index service also shows to
 * remove taken-over files (ADR 0083).
 */
export interface CountSource {
  space: string;
  /** A path, or an http(s) address of `/counts/requests`. */
  requestFile: string;
  /** For an address: TAFLUX_INBOX_TOKEN_<NAME>. */
  token?: string;
  index: Pick<PostgresVecIndex, "writeOmissionCount" | "omissionCount">;
}

export class CountAnswerer {
  private timer: NodeJS.Timeout | undefined;
  private readonly offsets = new Map<string, number>();
  /** The last failure per source, logged once. */
  private readonly failed = new Map<string, string>();
  private busy = false;

  constructor(
    private readonly indexer: Indexer,
    /** Per filtering space: its request log, and its database. */
    private readonly sources: CountSource[],
    private readonly log: (line: string) => void = () => undefined,
  ) {}

  start(everyMs: number = COUNT_POLL_MS): void {
    if (this.timer || everyMs <= 0) return;
    this.timer = setInterval(() => {
      void this.once();
    }, everyMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Reads what is new in every log and answers it. Tests call it directly. */
  async once(): Promise<number> {
    if (this.busy) return 0;
    this.busy = true;
    let answered = 0;
    try {
      for (const src of this.sources) {
        for (const req of await this.newLines(src)) {
          if (req.space !== src.space) continue;
          // Answered already (a restart reads the log again from the start).
          if (await src.index.omissionCount(req.delivery_id, req.kind)) continue;
          const count =
            req.kind === "confidentiality"
              ? await this.indexer.withheld(
                  src.space,
                  req.query ?? "",
                  req.limit,
                  req.delivery_id,
                )
              : await this.indexer.hiddenPrecedence(
                  src.space,
                  (req.hits ?? []) as unknown as QueryHit[],
                  req.terms ?? {},
                  req.delivery_id,
                );
          await src.index.writeOmissionCount({
            delivery_id: req.delivery_id,
            kind: req.kind,
            withheld: count.withheld,
            checked: count.checked,
          });
          answered += 1;
        }
      }
    } catch (err) {
      this.log(`count requests: ${String(err)}`);
    } finally {
      this.busy = false;
    }
    return answered;
  }

  private async newLines(src: CountSource): Promise<CountRequest[]> {
    const key = src.requestFile;
    const from = this.offsets.get(key) ?? 0;
    let chunk: RequestChunk;
    try {
      chunk = isRemoteSource(src.requestFile)
        ? await fetchRequestChunk(src.requestFile, src.token ?? "", from)
        : await readRequestChunk(src.requestFile, from);
      this.failed.delete(key);
    } catch (err) {
      // An endpoint that cannot be reached is logged once per kind of
      // failure, not every 0.5 s; the next round tries again.
      const msg = String(err);
      if (this.failed.get(key) !== msg) {
        this.failed.set(key, msg);
        this.log(`count requests of ${src.space}: ${msg}`);
      }
      return [];
    }
    this.offsets.set(key, chunk.next);
    const out: CountRequest[] = [];
    for (const line of chunk.lines) {
      const req = parseRequest(line);
      if (req) out.push(req);
    }
    return out;
  }
}

/** The most one read of a request log returns, so a flooded log cannot stall the service. */
export const COUNT_CHUNK_BYTES = 1024 * 1024;

/**
 * Whole lines of a request log after byte `after`. `from` is where the read
 * started: 0 again when the file is shorter than `after` (replaced or cut).
 * `next` is where the next read starts. Read by the index service from a
 * file on the same machine, and by the cloud endpoint for
 * `GET /counts/requests` (ADR 0083): the same rule on both ways.
 */
export interface RequestChunk {
  from: number;
  next: number;
  lines: string[];
}

export async function readRequestChunk(file: string, after: number): Promise<RequestChunk> {
  let size: number;
  try {
    size = (await stat(file)).size;
  } catch {
    return { from: after, next: after, lines: [] };
  }
  const from = size < after ? 0 : after;
  if (size === from) return { from, next: from, lines: [] };
  const length = Math.min(size - from, COUNT_CHUNK_BYTES);
  const fh = await open(file, "r");
  let text: string;
  try {
    const buf = Buffer.alloc(length);
    await fh.read(buf, 0, length, from);
    text = buf.toString("utf8");
  } finally {
    await fh.close();
  }
  // Only whole lines; the rest is read next round.
  const end = text.lastIndexOf("\n");
  if (end < 0) {
    // A single line longer than one read: skipped.
    const next = length === COUNT_CHUNK_BYTES ? from + length : from;
    return { from, next, lines: [] };
  }
  return {
    from,
    next: from + Buffer.byteLength(text.slice(0, end + 1)),
    lines: text.slice(0, end).split("\n"),
  };
}

/**
 * The index service's half of `GET /counts/requests` on the cloud endpoint
 * (ADR 0083). The answer is checked for its shape; a wrong one throws, and
 * the offset stays where it was.
 */
export async function fetchRequestChunk(
  url: string,
  token: string,
  after: number,
): Promise<RequestChunk> {
  const u = new URL(url);
  u.searchParams.set("after", String(after));
  const res = await fetch(u, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(COUNTS_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`${u.origin}: status ${res.status}`);
  const body = (await res.json()) as Partial<RequestChunk>;
  const int = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0;
  if (
    !int(body.from) ||
    !int(body.next) ||
    body.next < body.from ||
    !Array.isArray(body.lines) ||
    !body.lines.every((l) => typeof l === "string")
  ) {
    throw new Error(`${u.origin}: not an answer of /counts/requests`);
  }
  return { from: body.from, next: body.next, lines: body.lines };
}

/** A request line, or null when it is not one (shape and size checked). */
export function parseRequest(line: string): CountRequest | null {
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const str = (x: unknown, max: number): x is string =>
    typeof x === "string" && x.length > 0 && x.length <= max;
  if (!str(o["delivery_id"], 200) || !str(o["space"], 100)) return null;
  if (o["kind"] === "confidentiality") {
    if (typeof o["query"] !== "string" || o["query"].length > 4000) return null;
    const limit = o["limit"];
    if (limit !== undefined && (typeof limit !== "number" || limit < 1 || limit > 100)) {
      return null;
    }
    return {
      delivery_id: o["delivery_id"],
      kind: "confidentiality",
      space: o["space"],
      at: String(o["at"] ?? ""),
      query: o["query"],
      ...(typeof limit === "number" ? { limit } : {}),
    };
  }
  if (o["kind"] === "contradiction") {
    const hits = o["hits"];
    if (!Array.isArray(hits) || hits.length > 100) return null;
    const clean: CountRequest["hits"] = [];
    for (const h of hits) {
      const x = h as Record<string, unknown>;
      const state = x?.["state"] as Record<string, unknown> | undefined;
      if (!str(x?.["file"], 1000) || !str(x?.["section_id"], 100)) return null;
      clean.push({
        file: x["file"] as string,
        section_id: x["section_id"] as string,
        state: { validity: String(state?.["validity"] ?? "") },
      });
    }
    const t = (o["terms"] ?? {}) as Record<string, unknown>;
    const terms: PrecedenceTerms = {};
    for (const k of ["contradiction", "exception", "refinement"] as const) {
      if (str(t[k], 100)) terms[k] = t[k] as string;
    }
    return {
      delivery_id: o["delivery_id"],
      kind: "contradiction",
      space: o["space"],
      at: String(o["at"] ?? ""),
      hits: clean,
      terms,
    };
  }
  return null;
}
