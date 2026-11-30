import pg from "pg";

import type { UnresolvedEdge } from "./entries.js";
import { ensureCacheSchema } from "./embedding-cache.js";
import { revokeReaderSql } from "./postgres-index.js";

/**
 * The format of a cached entry (ADR 0053). Raise it whenever the code that
 * works out an entry changes what it gives for the same note: the parse
 * (`parseDocument`, `addressableView`, `noteStateOf`), the admission of
 * sections (`entriesForNote`), or the edges (`unresolvedEdgesForNote`,
 * `edgesOfSection`, `deriveStructuralEdges`). An entry of another format is
 * never read and goes with the next full pass.
 *
 * Why a number to raise and not a check: the table outlives the program.
 * After an update that changes these functions, an old entry would give
 * the old edges for every note that did not change since, without any sign;
 * a cache in memory could not, it starts empty with every program. The
 * tripwire `mcp-server/test/edge-cache.test.ts` keeps a fingerprint of the
 * demo's entries for each format number (`ENTRIES_OF_FORMAT`): code that
 * changes what an entry holds turns it red there, and the remedy is to raise
 * this number (for the demo's notes; a change that leaves them alike goes
 * unseen).
 */
export const EDGE_CACHE_FORMAT = 1;

/** The key of one note's entry, besides space and format. */
export interface EdgeCacheKey {
  /** The git blob hash of the note's text (`git ls-tree`). */
  blob: string;
  path: string;
  /**
   * A hash over the structure this note's edges depend on: `schema/`, the
   * trust spaces and the manifest of the note's own bundle (ADR 0055).
   * Worked out by the caller, per note.
   */
  context: string;
}

/** One cached entry: a note's edges in one space, its far ends not located. */
export interface EdgeCacheRow extends EdgeCacheKey {
  edges: UnresolvedEdge[];
}

/**
 * The edges of every note, kept under the git blob hash of its text, in the
 * most closed database (ADR 0053, decided 2026-11-28).
 *
 * WHO reads and writes it: only the index service. WHAT it holds: per note
 * and space, the note's edges as `unresolvedEdgesForNote` gives them —
 * section ids, the kind of edge, the address of the far end, an edge's note
 * (one line). No text of a section. WHERE: the table `cache.note_edges`,
 * beside `cache.embeddings`, in the schema `cache` the reading role cannot
 * reach (ADR 0022).
 *
 * WHEN it is read: only by a small pass in which the place of a section id
 * changed (a note added, moved or removed, an id that came into or went out
 * of a note, a section a filtering space admits for the first time): the
 * edges of the other notes that point at such an id are taken from here and
 * written anew (ADR 0054). Until 2026-11-28 such a pass read and parsed
 * every note, each with its own `git show`: 95 s per new note at 10 000
 * notes (ADR 0053, Context). A full pass and the consistency check never
 * read it (fail-safe: a wrong entry cannot hide from them).
 *
 * The key, and why each part:
 *  - `blob, path`: the same text at the same place gives the same edges;
 *    the path counts, because edges name their own file and the bundle
 *    follows from it;
 *  - `context`: a hash over the structure the note's edges depend on
 *    (`schema/`, trust spaces, the manifest of the note's own bundle) —
 *    after a change there, no entry made before is read. Per note since
 *    2026-11-29 (ADR 0055): until then one hash over every manifest, so a
 *    change to one bundle's manifest left no entry of any note usable, and
 *    the pass for that bundle would have parsed every other note;
 *  - `format`: `EDGE_CACHE_FORMAT`, for a change of the code;
 *  - `space`: which sections a space admits decides which edges it gets.
 *
 * Every failure of this table makes the pass work the edges out as before
 * (the callers catch and go on): it may make a pass slow, never wrong.
 */
export class EdgeCache {
  private readonly ready: Promise<void>;
  private readonly pool: pg.Pool;

  constructor(
    /** The most closed database. */
    url: string,
  ) {
    this.pool = new pg.Pool({ connectionString: url, max: 2 });
    // A lost idle connection must not end the process (as PostgresVecIndex).
    this.pool.on("error", (err) => {
      console.error(`[taflux] postgres connection lost: ${err.message}`);
    });
    this.ready = this.init();
    this.ready.catch(() => undefined);
  }

  private async init(): Promise<void> {
    // The schema is made at the same moment by the vector cache, from
    // another pool: one lock for both (`ensureCacheSchema`).
    await ensureCacheSchema(this.pool);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS cache.note_edges (
        blob text NOT NULL,
        path text NOT NULL,
        context text NOT NULL,
        format integer NOT NULL,
        space text NOT NULL,
        edges jsonb NOT NULL,
        PRIMARY KEY (blob, path, context, format, space)
      )`);
    await this.pool.query(revokeReaderSql("cache.note_edges"));
  }

  /** The cached edges of these notes, by path; a note not found is absent. */
  async get(
    space: string,
    notes: readonly EdgeCacheKey[],
  ): Promise<Map<string, UnresolvedEdge[]>> {
    await this.ready;
    const out = new Map<string, UnresolvedEdge[]>();
    if (notes.length === 0) return out;
    const res = await this.pool.query(
      `SELECT c.path, c.edges
         FROM cache.note_edges c
         JOIN unnest($3::text[], $4::text[], $5::text[]) AS k(blob, path, context)
           ON k.blob = c.blob AND k.path = c.path AND k.context = c.context
        WHERE c.format = $1 AND c.space = $2`,
      [
        EDGE_CACHE_FORMAT,
        space,
        notes.map((n) => n.blob),
        notes.map((n) => n.path),
        notes.map((n) => n.context),
      ],
    );
    for (const r of res.rows as { path: string; edges: UnresolvedEdge[] }[]) {
      out.set(r.path, r.edges);
    }
    return out;
  }

  /**
   * Stores these entries, replacing one with the same key: a full pass
   * writes what it worked out from the notes over what was there, so a
   * wrong entry does not outlive it.
   */
  async put(space: string, rows: readonly EdgeCacheRow[]): Promise<void> {
    await this.ready;
    // One row per key: a second one in the same statement is an error of
    // ON CONFLICT DO UPDATE.
    const unique = new Map<string, EdgeCacheRow>();
    for (const r of rows) unique.set(`${r.blob}\u0000${r.path}\u0000${r.context}`, r);
    const all = [...unique.values()];
    for (let i = 0; i < all.length; i += 1000) {
      const part = all.slice(i, i + 1000);
      await this.pool.query(
        `INSERT INTO cache.note_edges (blob, path, context, format, space, edges)
         SELECT k.blob, k.path, k.context, $1, $2, k.edges::jsonb
           FROM unnest($3::text[], $4::text[], $5::text[], $6::text[])
                AS k(blob, path, context, edges)
         ON CONFLICT (blob, path, context, format, space)
         DO UPDATE SET edges = EXCLUDED.edges`,
        [
          EDGE_CACHE_FORMAT,
          space,
          part.map((r) => r.blob),
          part.map((r) => r.path),
          part.map((r) => r.context),
          part.map((r) => JSON.stringify(r.edges)),
        ],
      );
    }
  }

  /**
   * After a full pass: removes every entry the repository no longer needs —
   * a text no file has at `head` any more, another structure, another
   * format. Without it every saved version of every note would stay.
   * Returns how many rows went.
   */
  async prune(keep: readonly EdgeCacheKey[]): Promise<number> {
    await this.ready;
    // Two statements, not one with OR. With `format <> $1 OR NOT EXISTS
    // (… unnest …)` Postgres keeps the entries to keep in a hash table only
    // while it fits into work_mem (4 MB by default); above that it compares
    // every row with every entry. Measured 2026-11-29: 0.2–0.3 s at 50 000
    // entries, aborted after 60 s at 100 000, and a full pass at 100 000
    // notes stood still here for minutes. Without OR it is a hash anti
    // join, which spills to disk when it must: 0.3 s at 100 000.
    const old = await this.pool.query("DELETE FROM cache.note_edges WHERE format <> $1", [EDGE_CACHE_FORMAT]);
    const gone = await this.pool.query(
      `DELETE FROM cache.note_edges c
        WHERE NOT EXISTS (
                SELECT 1 FROM unnest($1::text[], $2::text[], $3::text[]) AS k(blob, path, context)
                 WHERE k.blob = c.blob AND k.path = c.path AND k.context = c.context)`,
      [keep.map((n) => n.blob), keep.map((n) => n.path), keep.map((n) => n.context)],
    );
    return (old.rowCount ?? 0) + (gone.rowCount ?? 0);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
