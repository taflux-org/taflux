import { createHash } from "node:crypto";

import pg from "pg";

import type { EmbedderPort, EmbedKind } from "@taflux/knowledge-store";

import {
  EMBEDDING_PREP_VERSION,
  revokeReaderSql,
  revokeReaderSchemaSql,
} from "./postgres-index.js";

/**
 * A cache of section vectors in the most closed database (entwurf §6).
 *
 * WHO uses it: only the index service (taflux-indexer). WHAT it holds: one
 * vector per (exact text sent to the model, model, preparation version).
 * WHERE: the table `cache.embeddings` — its own schema `cache` in the most
 * closed space's database. The other databases hold vectors only as data of
 * their sections, never as a cache, so the same vector is not kept twice per
 * database.
 *
 * Why its own schema (docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-96d76fc): the whole derived index (`public`, later `catalog`)
 * can then be thrown away with one `DROP SCHEMA … CASCADE` without losing
 * the vectors, which take hours to compute again without a GPU. `init` moves an old
 * `public.embeddings` over once.
 *
 * Why the key is the model input and not the confirmation hash
 * (`anchorHash`): that one says "same content for a person"; a different
 * title, or a changed preparation, gives the model a different input and
 * must give a different vector.
 *
 * Effect: a text that did not change is never sent to the model again —
 * not when a note is moved, copied or superseded with the same text, not
 * when the second space's database is filled with the same section, and
 * not after the rest of the index was dropped for a schema change (this
 * table is not dropped with it).
 *
 * Search requests (`kind: "query"`) pass through uncached: they are many,
 * mostly unique, and need a different instruction in front.
 */
export class CachingEmbedder implements EmbedderPort {
  readonly dimension: number;
  readonly truncatable?: boolean;
  readonly identity?: string;
  private readonly ready: Promise<void>;
  private readonly pool: pg.Pool;
  private readonly ownsPool: boolean;
  private readonly portion: number;

  constructor(
    private readonly inner: EmbedderPort,
    /** The most closed database: a connection string, or an open pool. */
    db: string | pg.Pool,
    /** Tests only: texts per portion (EMBEDDING_CACHE_PORTION). */
    opts: { portion?: number } = {},
  ) {
    this.portion = opts.portion ?? EMBEDDING_CACHE_PORTION;
    this.ownsPool = typeof db === "string";
    this.pool =
      typeof db === "string"
        ? new pg.Pool({ connectionString: db, max: 2 })
        : db;
    // See PostgresVecIndex: a lost idle connection must not end the process.
    if (this.ownsPool) {
      this.pool.on("error", (err) => {
        console.error(`[taflux] postgres connection lost: ${err.message}`);
      });
    }
    this.dimension = inner.dimension;
    if (inner.truncatable !== undefined) this.truncatable = inner.truncatable;
    if (inner.identity !== undefined) this.identity = inner.identity;
    this.ready = this.init();
    this.ready.catch(() => undefined);
  }

  /** The model part of the key: name and length of its vectors. */
  private modelKey(): string {
    return `${this.inner.identity ?? "unnamed"}/${this.dimension}`;
  }

  private async init(): Promise<void> {
    await this.pool.query("CREATE EXTENSION IF NOT EXISTS vector");
    await ensureCacheSchema(this.pool);
    // Move an older cache (public.embeddings) instead of
    // starting empty: thrown away, it would cost every vector again.
    await this.pool.query(`
      DO $taflux$
      BEGIN
        IF to_regclass('public.embeddings') IS NOT NULL
           AND to_regclass('cache.embeddings') IS NULL THEN
          ALTER TABLE public.embeddings SET SCHEMA cache;
        END IF;
      END
      $taflux$`);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS cache.embeddings (
        input_hash text NOT NULL,
        model text NOT NULL,
        prep_version integer NOT NULL,
        vector halfvec NOT NULL,
        PRIMARY KEY (input_hash, model, prep_version)
      )`);
    // Only the index service reads the cache; the reading role of the
    // database gets no right on it (ADR 0022), not even through the default
    // privileges of roles.sh.
    await this.pool.query(revokeReaderSql("cache.embeddings"));
  }

  async embed(texts: string[], kind?: EmbedKind): Promise<number[][]> {
    if (kind === "query") return this.inner.embed(texts, kind);
    await this.ready;
    const inputs = texts.map((text) => ({ text, hash: inputHash(text) }));
    const hashes = inputs.map((input) => input.hash);
    const found = new Map<string, number[]>();
    if (hashes.length) {
      const res = await this.pool.query(
        `SELECT input_hash, vector::text AS v FROM cache.embeddings
          WHERE model = $1 AND prep_version = $2 AND input_hash = ANY($3)`,
        [this.modelKey(), EMBEDDING_PREP_VERSION, [...new Set(hashes)]],
      );
      for (const r of res.rows as { input_hash: string; v: string }[]) {
        found.set(r.input_hash, parseVector(r.v));
      }
    }
    const missing = inputs.filter((input) => !found.has(input.hash));
    if (missing.length) {
      // Each distinct missing text once, even if it occurs several times:
      // the map keeps one entry per hash.
      const unique = [...new Map(missing.map((m) => [m.hash, m.text]))];
      // In portions: each portion goes to the model, and its vectors go
      // into the table before the next portion is asked for. A stopped
      // pass loses at most one portion; the next pass finds the rest here,
      // and the table's row count shows how far a pass is. In one call,
      // every vector would stay in memory until the last one: some 10 000
      // new sections with the real model on a Mac are an hour without a
      // row written, all of it lost on a stop.
      for (let p = 0; p < unique.length; p += this.portion) {
        const part = unique.slice(p, p + this.portion);
        const vectors = await this.inner.embed(
          part.map(([, text]) => text),
          kind,
        );
        const rows = part.map(([hash], j): [string, number[]] => [
          hash,
          // biome-ignore lint/style/noNonNullAssertion: embed returns one vector per text, in the order of the texts.
          vectors[j]!,
        ]);
        for (const [hash, vector] of rows) found.set(hash, vector);
        await this.store(rows);
      }
    }
    this.lastStats = { asked: texts.length, computed: missing.length };
    // biome-ignore lint/style/noNonNullAssertion: every hash is in `found`, read from the cache above or computed in the loop.
    return hashes.map((h) => found.get(h)!);
  }

  /** How many vectors the last call needed from the model; for tests and logs. */
  lastStats: { asked: number; computed: number } = { asked: 0, computed: 0 };

  /**
   * Writes the vectors with their hashes, in groups of
   * EMBEDDING_CACHE_INSERT_BATCH, one statement each. One INSERT per vector
   * would send 40 000 statements in the first pass over 10 000 notes
   * (40 000 sections), 5.8 s of its 41 s.
   */
  private async store(rows: readonly (readonly [string, number[]])[]): Promise<void> {
    for (let j = 0; j < rows.length; j += EMBEDDING_CACHE_INSERT_BATCH) {
      const part = rows.slice(j, j + EMBEDDING_CACHE_INSERT_BATCH);
      await this.pool.query(
        `INSERT INTO cache.embeddings (input_hash, model, prep_version, vector)
         SELECT k.h, $1::text, $2::integer, k.v::halfvec
           FROM unnest($3::text[], $4::text[]) AS k(h, v)
         ON CONFLICT DO NOTHING`,
        [
          this.modelKey(),
          EMBEDDING_PREP_VERSION,
          part.map(([hash]) => hash),
          part.map(([, vector]) => `[${vector.join(",")}]`),
        ],
      );
    }
  }

  /**
   * «Vektoren neu berechnen» (entwurf §5): forgets every cached vector of
   * the current model, so the next pass asks the model again. For a model
   * whose output changed under the same name.
   */
  async close(): Promise<void> {
    if (this.ownsPool) await this.pool.end();
  }

  /**
   * «Vektoren neu berechnen» for one bundle (ADR 0064): forgets the cached
   * vectors of these model inputs only, so the next pass over the bundle
   * asks the model again for them and for no other text.
   */
  async forgetInputs(texts: readonly string[]): Promise<number> {
    await this.ready;
    if (texts.length === 0) return 0;
    const res = await this.pool.query(
      "DELETE FROM cache.embeddings WHERE model = $1 AND input_hash = ANY($2)",
      [this.modelKey(), [...new Set(texts.map(inputHash))]],
    );
    return res.rowCount ?? 0;
  }

  async forgetModel(): Promise<number> {
    await this.ready;
    const res = await this.pool.query(
      "DELETE FROM cache.embeddings WHERE model = $1",
      [this.modelKey()],
    );
    return res.rowCount ?? 0;
  }
}

/**
 * The schema `cache`, closed to the reading role. Used by the vector cache
 * and the edge cache (ADR 0053), whose pools start at the same moment in
 * one index service. `CREATE SCHEMA IF NOT EXISTS` is not safe against a
 * second session doing the same: the loser fails with a unique violation
 * (the vector cache's start then fails for good, and with it every
 * pass). So both
 * take the same advisory lock for the transaction: the second waits, then
 * finds the schema there.
 *
 * Fail-closed toward the reading role: a new schema grants nothing to
 * PUBLIC, and this says so explicitly, so that a later default privilege
 * cannot open it. Without USAGE on the schema the reader cannot reach any
 * table in it, whatever rights a table carries.
 */
export async function ensureCacheSchema(pool: pg.Pool): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT pg_advisory_xact_lock(hashtext('taflux-cache-schema'))");
    await c.query("CREATE SCHEMA IF NOT EXISTS cache");
    await c.query("REVOKE ALL ON SCHEMA cache FROM PUBLIC");
    await c.query(revokeReaderSchemaSql("cache"));
    await c.query("COMMIT");
  } catch (err) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    c.release();
  }
}

/**
 * Vectors per INSERT when the cache stores new ones. A vector of 4096
 * dimensions is about 40 KB as text; 200 of them keep a statement near
 * 8 MB.
 */
const EMBEDDING_CACHE_INSERT_BATCH = 200;

/**
 * Texts the cache gives the model before it writes their vectors: one
 * INSERT each (EMBEDDING_CACHE_INSERT_BATCH). With the real model on a
 * Mac some 70 s of work, the most a stopped pass loses.
 */
const EMBEDDING_CACHE_PORTION = 200;

function inputHash(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function parseVector(text: string): number[] {
  return text
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map(Number);
}
