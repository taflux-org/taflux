import { describe, it, expect, afterAll } from "vitest";
import pg from "pg";

import { EDGE_CACHE_FORMAT, EdgeCache } from "../src/edge-cache.js";
import { freshTestDatabase, type TestDatabase } from "../src/testing.js";

/**
 * The clean-up of the edge cache after a full pass (`prune`, ADR 0053) at
 * the size of a large repository. Until 2026-11-29 it was one DELETE with
 * `format <> $1 OR NOT EXISTS (… unnest …)`: Postgres keeps the entries to
 * keep in a hash table only while they fit into work_mem (4 MB by
 * default), above that it compares every row with every entry. Measured:
 * 0.2–0.3 s at 50 000 entries, aborted after 60 s at 100 000; a full pass
 * at 100 000 notes stood still there for minutes. Now two statements, the
 * second a hash anti join (0.3 s at 100 000).
 *
 * Both sides: at 100 000 entries it is done in well under the time the
 * old form needed, and it removed exactly what no file needs (another
 * format, a text no file has) and kept every other entry.
 */

const N = 100_000;
const dbs: TestDatabase[] = [];

afterAll(async () => {
  for (const db of dbs) await db.drop().catch(() => undefined);
});

describe("edge cache clean-up at 100 000 entries", () => {
  it("removes exactly what no file needs, in seconds", async () => {
    const db = await freshTestDatabase("ecp");
    dbs.push(db);
    const cache = new EdgeCache(db.url);
    const c = new pg.Client({ connectionString: db.url });
    await c.connect();
    try {
      // The table exists once the cache is ready.
      await cache.get("local", []);
      await c.query(
        `INSERT INTO cache.note_edges (blob, path, context, format, space, edges)
           SELECT 'b' || i, 'n/' || i || '.md', 'ctx', $1, 'local', '[]'::jsonb FROM generate_series(1, $2) i`,
        [EDGE_CACHE_FORMAT, N],
      );
      // To go: 10 of another format, 10 with a text no file has.
      await c.query(
        `INSERT INTO cache.note_edges (blob, path, context, format, space, edges)
           SELECT 'b' || i, 'n/' || i || '.md', 'ctx', $1, 'local', '[]'::jsonb FROM generate_series(1, 10) i`,
        [EDGE_CACHE_FORMAT + 1000],
      );
      await c.query(
        `INSERT INTO cache.note_edges (blob, path, context, format, space, edges)
           SELECT 'alt' || i, 'n/' || i || '.md', 'ctx', $1, 'local', '[]'::jsonb FROM generate_series(1, 10) i`,
        [EDGE_CACHE_FORMAT],
      );
      const keep = Array.from({ length: N }, (_, k) => ({ blob: `b${k + 1}`, path: `n/${k + 1}.md`, context: "ctx" }));
      const t0 = performance.now();
      const removed = await cache.prune(keep);
      const ms = performance.now() - t0;
      expect(ms, `prune of ${N} entries took ${Math.round(ms)} ms`).toBeLessThan(20_000);
      expect(removed).toBe(20);
      const left = await c.query<{ n: string }>("SELECT count(*) AS n FROM cache.note_edges");
      expect(Number(left.rows[0]!.n)).toBe(N);
    } finally {
      await c.end();
      await cache.close();
    }
  }, 120_000);
});
