import { randomBytes } from "node:crypto";
import { mkdir, open, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { ClassifyInput, WithheldCount } from "@taflux/knowledge-store";
import type { PostgresVecIndex } from "@taflux/retrieval";
import pg from "pg";
import { COUNTS_TIMEOUT_MS, isRemoteSource } from "../inbox/transfer.js";
import type { ClassifyResult } from "../operations/search-index.js";
import type { Indexer } from "./indexer.js";
import type { IndexService } from "./port.js";

/**
 * Counting what a filtering endpoint withheld, without a call inward
 * (Entscheid 24; docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-9a4acd9; the user's proposal, worked out).
 *
 * WHO does WHAT, WHEN, WHERE:
 *  1. The endpoint of a filtering space (the cloud) answers a search and
 *     writes one line per question into its own request file
 *     (`count-requests.jsonl`, outside; from step 11 in `/state`).
 *  2. The index service, inside, reads that file every 0.5 s
 *     (`CountAnswerer`), counts in the closed database, and writes ONLY the
 *     number into the table `delivery_omissions` of the filtering space's
 *     own database.
 *  3. The endpoint waits at most 2 s for that row in its own database
 *     (`DeferredCountService`). Found: the model sees what `disclosure`
 *     allows. Not found: «not checked».
 *  4. The endpoint takes its line out of the file, found or not: the line
 *     holds the text of the search, and nobody needs it any more
 *     (ADR 0112).
 *
 * The endpoint does not ask the index service over HTTP for each count:
 * that would be a call from the cloud into the closed area, which
 * Entscheid 15 rules out.
 */

export const COUNT_REQUESTS_FILE = "count-requests.jsonl";

/** One line of the request file. Written by the endpoint, read inside. */
export interface CountRequest {
  delivery_id: string;
  kind: "confidentiality";
  space: string;
  at: string;
  query: string;
  /**
   * The bundles the asking person may read, as ids: only there is counted.
   * Not who she is or her groups: the file lies outside.
   */
  bundles: string[];
  limit?: number;
}

/** How long the endpoint waits for the count (Entscheid 24). */
export const COUNT_WAIT_MS = 2_000;
/** How often the index service reads the request files. */
export const COUNT_POLL_MS = 500;

/**
 * The request file of an endpoint: exactly the requests somebody still
 * waits for. Every change writes the whole file under another name and
 * renames it, so a reader sees the old or the new one, never half of one.
 */
class RequestFile {
  private readonly waiting = new Map<string, string>();
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly path: string) {}

  add(req: CountRequest): Promise<void> {
    this.waiting.set(req.delivery_id, JSON.stringify(req));
    return this.write();
  }

  remove(deliveryId: string): Promise<void> {
    this.waiting.delete(deliveryId);
    return this.write();
  }

  /** One write at a time; each writes what is waiting when its turn comes. */
  write(): Promise<void> {
    const next = this.writing.then(async () => {
      if (this.waiting.size === 0) {
        await rm(`${this.path}.tmp`, { force: true });
        await rm(this.path, { force: true });
        return;
      }
      await mkdir(dirname(this.path), { recursive: true });
      const tmp = `${this.path}.tmp`;
      await writeFile(tmp, `${[...this.waiting.values()].join("\n")}\n`, "utf8");
      await rename(tmp, this.path);
    });
    this.writing = next.catch(() => undefined);
    return next;
  }
}

/**
 * One per path in this process: two services writing the same file on their
 * own would each drop the lines of the other.
 */
const requestFiles = new Map<string, RequestFile>();

function requestFileAt(path: string): RequestFile {
  let f = requestFiles.get(path);
  if (!f) {
    f = new RequestFile(path);
    requestFiles.set(path, f);
    // Lines an earlier process left behind: nobody waits for them.
    void f.write().catch(() => undefined);
  }
  return f;
}

/**
 * The index service as a filtering endpoint sees it: nothing it can call.
 * It announces nothing (the service finds commits by looking), rebuilds
 * nothing, classifies nothing (fail closed: `undefined` is the most closed
 * answer), and gets its counts the deferred way.
 */
export class DeferredCountService implements IndexService {
  private pool: pg.Pool | undefined;
  private readonly requests: RequestFile;

  constructor(
    private readonly opts: {
      /** The endpoint's own request file. */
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
  ) {
    this.requests = requestFileAt(opts.requestFile);
  }

  private db(): pg.Pool {
    if (!this.pool) {
      const url = typeof this.opts.ownUrl === "function" ? this.opts.ownUrl() : this.opts.ownUrl;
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
    bundles: readonly string[],
  ): Promise<WithheldCount> {
    return this.ask({
      delivery_id: `dlv-${randomBytes(6).toString("hex")}`,
      kind: "confidentiality",
      space,
      at: new Date().toISOString(),
      query,
      bundles: [...bundles],
      ...(limit === undefined ? {} : { limit }),
    });
  }

  private async answered(req: CountRequest): Promise<WithheldCount | undefined> {
    try {
      const res = await this.db().query(
        "SELECT withheld, unconfirmed, checked FROM delivery_omissions WHERE delivery_id = $1 AND kind = $2",
        [req.delivery_id, req.kind],
      );
      const row = res.rows[0] as Required<WithheldCount> | undefined;
      return row ? { withheld: row.withheld, unconfirmed: row.unconfirmed, checked: row.checked } : undefined;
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
      await this.requests.add(req);
      const until = Date.now() + (this.opts.waitMs ?? COUNT_WAIT_MS);
      const look = this.opts.lookMs ?? 100;
      for (;;) {
        const r = await this.answered(req);
        if (r) return r;
        if (Date.now() >= until) return unknown;
        await new Promise((res) => setTimeout(res, look));
      }
    } catch {
      return unknown;
    } finally {
      // Not waited for: the answer does not depend on it.
      void this.requests.remove(req.delivery_id).catch(() => undefined);
    }
  }

  async close(): Promise<void> {
    await this.pool?.end().catch(() => undefined);
  }
}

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

/**
 * The index service's side: reads the request file of each filtering space
 * and answers it. The file was written outside, by a side trusted less:
 * every line is checked for shape and size.
 */
export class CountAnswerer {
  private timer: NodeJS.Timeout | undefined;
  /** Per source, the requests in its file that are answered already. */
  private readonly done = new Map<string, Set<string>>();
  /** The last failure per source, logged once. */
  private readonly failed = new Map<string, string>();
  private busy = false;

  constructor(
    private readonly indexer: Indexer,
    /** Per filtering space: its request file, and its database. */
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

  /** Reads every file and answers what is new. Tests call it directly. */
  async once(): Promise<number> {
    if (this.busy) return 0;
    this.busy = true;
    let answered = 0;
    try {
      for (const src of this.sources) {
        for (const req of await this.newRequests(src)) {
          const count = await this.indexer.withheld(src.space, req.query, req.limit, req.bundles);
          await src.index.writeOmissionCount({
            delivery_id: req.delivery_id,
            kind: req.kind,
            withheld: count.withheld,
            unconfirmed: count.unconfirmed ?? 0,
            checked: count.checked,
          });
          this.done.get(src.requestFile)?.add(req.delivery_id);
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

  /** The requests in the file of `src` that have no answer yet. */
  private async newRequests(src: CountSource): Promise<CountRequest[]> {
    const key = src.requestFile;
    let lines: string[];
    try {
      lines = isRemoteSource(key) ? await fetchRequests(key, src.token ?? "") : await readRequests(key);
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
    const here = lines.map(parseRequest).filter((r): r is CountRequest => r !== null && r.space === src.space);
    // Answered ones stay in the file until the endpoint has seen the answer.
    // Only the ids still in the file are remembered, so the set stays small.
    const before = this.done.get(key);
    this.done.set(key, new Set(here.map((r) => r.delivery_id).filter((id) => before?.has(id))));
    const out: CountRequest[] = [];
    for (const r of here) {
      if (this.done.get(key)?.has(r.delivery_id)) continue;
      // Answered by an earlier process of this service.
      if (await src.index.omissionCount(r.delivery_id, r.kind)) this.done.get(key)?.add(r.delivery_id);
      else out.push(r);
    }
    return out;
  }
}

/** The most one read of a request file returns, so a flooded file cannot stall the service. */
export const COUNT_READ_BYTES = 1024 * 1024;

/**
 * The whole lines of a request file; none when there is no file (nobody
 * waits). Read by the index service from a file on the same machine, and by
 * the cloud endpoint for `GET /counts/requests` (ADR 0083): the same rule on
 * both ways.
 */
export async function readRequests(file: string): Promise<string[]> {
  let length: number;
  try {
    length = Math.min((await stat(file)).size, COUNT_READ_BYTES);
  } catch {
    return [];
  }
  let text: string;
  try {
    const fh = await open(file, "r");
    try {
      const buf = Buffer.alloc(length);
      const { bytesRead } = await fh.read(buf, 0, length, 0);
      text = buf.toString("utf8", 0, bytesRead);
    } finally {
      await fh.close();
    }
  } catch (err) {
    // Removed between the two calls: nobody waits any more.
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const end = text.lastIndexOf("\n");
  return end < 0 ? [] : text.slice(0, end).split("\n");
}

/**
 * The index service's half of `GET /counts/requests` on the cloud endpoint
 * (ADR 0083). The answer is checked for its shape; a wrong one throws.
 */
export async function fetchRequests(url: string, token: string): Promise<string[]> {
  const u = new URL(url);
  const res = await fetch(u, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(COUNTS_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`${u.origin}: status ${res.status}`);
  const body = (await res.json()) as { lines?: unknown };
  if (!Array.isArray(body.lines) || !body.lines.every((l): l is string => typeof l === "string")) {
    throw new Error(`${u.origin}: not an answer of /counts/requests`);
  }
  return body.lines;
}

/** The most bundles one request may name; more is no request. */
const MAX_BUNDLES = 10_000;

/** A list of bundle ids from outside, or null when it is not one. */
export function bundleIdList(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length > MAX_BUNDLES) return null;
  return v.every((x): x is string => typeof x === "string" && x.length <= 100) ? v : null;
}

/**
 * A request line, or null when it is not one (shape and size checked). A
 * line without `bundles` is none: nobody said what the person may read, and
 * the endpoint reports «not checked».
 */
export function parseRequest(line: string): CountRequest | null {
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const str = (x: unknown, max: number): x is string => typeof x === "string" && x.length > 0 && x.length <= max;
  if (!str(o.delivery_id, 200) || !str(o.space, 100)) return null;
  if (o.kind !== "confidentiality") return null;
  if (typeof o.query !== "string" || o.query.length > 4000) return null;
  const bundles = bundleIdList(o.bundles);
  if (!bundles) return null;
  const limit = o.limit;
  if (limit !== undefined && (typeof limit !== "number" || limit < 1 || limit > 100)) return null;
  return {
    delivery_id: o.delivery_id,
    kind: "confidentiality",
    space: o.space,
    at: String(o.at ?? ""),
    query: o.query,
    bundles,
    ...(typeof limit === "number" ? { limit } : {}),
  };
}
