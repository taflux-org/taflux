import { describe, it, expect } from "vitest";

import type { EmbedderPort, IndexEntry } from "@taflux/knowledge-store";
import { BundleMap, readableBundlesFor } from "@taflux/knowledge-store";
import type { PostgresVecIndex, PostgresVecIndexOptions } from "../src/postgres-index.js";
import { pgIndex, pgIndexOn, rowsOf } from "./pg-index.js";

/**
 * Tripwire: the HNSW index hands the vector arm every candidate it asks
 * for, also when all of them lie in one partition.
 *
 * Why: pgvector's HNSW index hands a query at most `hnsw.ef_search`
 * candidates, 40 unless set. `PostgresVecIndex` sets it on every new
 * connection of its pool: twice what the arm asks the index for, at least
 * 100. The arm asks for `poolSize` (50), or with a shortened search vector
 * for `oversample` times as many (200), re-ordered by the full vector.
 * Too small a value cuts that list without any error
 * (docs/entwurf/leserkreis-partitionen.md#tfx-8239069).
 *
 * Preconditions, written down rather than inherited:
 * - All sections lie in one partition: no bundle manifests, so every
 *   section belongs to the same (absent) bundle.
 * - The search really goes through the HNSW index. With 60 rows the
 *   planner would rather read the table and sort it, which is exact and
 *   would make this test green with any `ef_search`. So the database
 *   forbids both for new sessions (`enable_seqscan`, `enable_sort` off),
 *   and the index is opened anew after that, on fresh connections.
 */

const UNBUNDLED = readableBundlesFor(new BundleMap([]), "agent");
const SECTIONS = 60;
const POOL = 50;
const QUERY = "Frage";

/** Distinct vectors, all close to the query's; the marker `#<n>` picks one. */
class StubEmbedder implements EmbedderPort {
  readonly dimension = 8;
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => {
      const m = /#(\d+)/.exec(t);
      if (!m) return [1, 0, 0, 0, 0, 0, 0, 0];
      const i = Number(m[1]);
      return [
        1,
        Math.sin(i) * 0.3,
        Math.cos(i) * 0.3,
        Math.sin(2 * i) * 0.3,
        Math.cos(2 * i) * 0.3,
        Math.sin(3 * i) * 0.2,
        Math.cos(3 * i) * 0.2,
        i / SECTIONS,
      ];
    });
  }
}

function entry(i: number): IndexEntry {
  return {
    file: "notes/viele.md",
    section_id: `sec-${String(i).padStart(3, "0")}`,
    title: `Abschnitt #${i}`,
    body: `Inhalt #${i}`,
    classification: "internal",
    classification_confirmed: true,
    validity: "current",
    trust: "confirmed",
    trust_admits_cloud: true,
    depth: 2,
  };
}

/**
 * Writes `entries`, then opens the index anew on connections that may use
 * neither a full table scan nor a sort (see the preconditions above).
 */
async function readerThroughHnsw(
  opts: Omit<PostgresVecIndexOptions, "url">,
  entries: IndexEntry[],
): Promise<PostgresVecIndex> {
  const writer = await pgIndex(opts);
  await writer.rebuild(entries);
  await rowsOf(
    writer,
    `DO $$ BEGIN
       EXECUTE format('ALTER DATABASE %I SET enable_seqscan = off', current_database());
       EXECUTE format('ALTER DATABASE %I SET enable_sort = off', current_database());
     END $$`,
  );
  await rowsOf(writer, "ANALYZE docs");
  return pgIndexOn(writer, opts);
}

/**
 * Two-pass layout: 64 numbers, of which the index holds the first 32. The
 * coarse half alone ranks section i on place i. The full vector puts the
 * sections 110 to 159 first: only they share the query's second half. So
 * the right 50 come out only if the index hands over at least 160 of the
 * 200 candidates the arm asks for.
 */
class TwoPassEmbedder implements EmbedderPort {
  readonly dimension = 64;
  readonly truncatable = true;
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => {
      const v = new Array<number>(64).fill(0);
      const m = /#(\d+)/.exec(t);
      if (!m) {
        v[0] = 1;
        v[32] = 1;
        return v;
      }
      const i = Number(m[1]);
      const angle = 0.002 + i * 0.006;
      v[0] = Math.cos(angle);
      v[1] = Math.sin(angle);
      if (isGolden(i)) v[32] = 1;
      else v[33] = 1;
      return v;
    });
  }
}

const isGolden = (i: number): boolean => i >= 110 && i < 160;

describe("hnsw.ef_search is at least the length of the vector rank list", () => {
  it("returns poolSize sections from one partition through the HNSW index", async () => {
    const embedder = new StubEmbedder();
    const reader = await readerThroughHnsw(
      { embedder, poolSize: POOL },
      Array.from({ length: SECTIONS }, (_, i) => entry(i)),
    );

    const arms = await reader.meaningArms(QUERY, { bundles: UNBUNDLED });
    // 50, not 40: the pool's setting reached the connection the arm used.
    expect(arms.vec).toHaveLength(POOL);
    // The other side of the rule: the list is still cut at poolSize, not
    // at ef_search; a longer pool would only cost ranking time.
    expect(arms.vec.length).toBeLessThan(SECTIONS);
  });

  it("with a shortened search vector, hands over the oversampled candidates", async () => {
    const reader = await readerThroughHnsw(
      { embedder: new TwoPassEmbedder(), poolSize: POOL, coarseDimension: 32, oversample: 4 },
      Array.from({ length: 250 }, (_, i) => entry(i)),
    );

    const arms = await reader.meaningArms(QUERY, { bundles: UNBUNDLED });
    const golden = Array.from({ length: 250 }, (_, i) => entry(i).section_id).filter((_, i) =>
      isGolden(i),
    );
    // All 50 come from coarse places 111 to 160: with ef_search 100 (twice
    // poolSize instead of twice the 200 asked for) none of them would.
    expect(arms.vec.map((h) => h.section_id).sort()).toEqual(golden.sort());
  });
});
