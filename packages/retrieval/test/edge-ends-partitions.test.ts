import { createHash } from "node:crypto";
import { BundleMap, type IndexEntry, RoleRegistry } from "@taflux/knowledge-store";
import type pg from "pg";
import { describe, expect, it, vi } from "vitest";

import { HashingEmbedder } from "../src/index.js";
import { type NoteRows, type PostgresVecIndex, readersKeyOf } from "../src/postgres-index.js";
import { pgIndex } from "./pg-index.js";

/**
 * ADR 0074: the far ends of edges, `lookupSection` with a bundle and the
 * check «far end held» read only the partitions they need. `doc_files`
 * says which bundle a file's sections lie in; `bundle_reader_groups` its key.
 *
 * Four bundles with three sets of reader groups: a and b ([planung]), c ([statik]),
 * d ([leitung]). The edges of a point into b and c; d has none, so a read
 * that touches d's partition reads too much.
 *
 * The plans are those of the statements the index really sends: the test
 * records them and asks PostgreSQL to run them again with EXPLAIN ANALYZE.
 */

const ROLES = new RoleRegistry({ planung: [], statik: [], leitung: [] });
const MAP = new BundleMap(
  [
    { path: "bundles/a", bundle_id: "bnd_a", readers: ["planung"] },
    { path: "bundles/b", bundle_id: "bnd_b", readers: ["planung"] },
    { path: "bundles/c", bundle_id: "bnd_c", readers: ["statik"] },
    { path: "bundles/d", bundle_id: "bnd_d", readers: ["leitung"] },
  ],
  ROLES,
);

function entry(bundle: string, n: number): IndexEntry {
  return {
    file: `bundles/${bundle}/n${n}.md`,
    section_id: `sec-${bundle}-${n}`,
    title: `Abschnitt ${bundle} ${n}`,
    body: `Text in Bundle ${bundle}, Notiz ${n}`,
    classification: "internal",
    classification_confirmed: true,
    validity: "current",
    trust: "confirmed",
    trust_admits_cloud: true,
    depth: 1,
    bundle: `bundles/${bundle}`,
    bundle_id: `bnd_${bundle}`,
    readers: MAP.readersOf(`bundles/${bundle}`),
  };
}

function note(bundle: string, n: number, sections = 1): NoteRows {
  const entries = Array.from({ length: sections }, (_, i) => {
    const e = entry(bundle, n);
    return i === 0 ? e : { ...e, section_id: `${e.section_id}-${i}`, title: `${e.title} ${i}` };
  });
  const edges =
    bundle === "a" && n === 1
      ? [
          {
            src_file: "bundles/a/n1.md",
            src_id: "sec-a-1",
            rel: "beruht_auf",
            dst_file: "bundles/b/n2.md",
            dst_id: "sec-b-2",
            origin: "stored",
            state: "confirmed",
          },
          {
            src_file: "bundles/a/n1.md",
            src_id: "sec-a-1",
            rel: "beruht_auf",
            dst_file: "bundles/c/n1.md",
            dst_id: "sec-c-1",
            origin: "stored",
            state: "confirmed",
          },
        ]
      : [];
  return { file: entries[0]!.file, entries, edges };
}

async function written(opts: { hideEdgesToMissing?: boolean } = {}): Promise<PostgresVecIndex> {
  const index = await pgIndex({ embedder: new HashingEmbedder(16), ...opts });
  await index.applyChanges({
    notes: [note("a", 1), note("b", 2), note("c", 1, 2), note("c", 2), note("d", 1)],
    removed: [],
    commit: "c1",
    replaceAll: true,
  });
  return index;
}

function poolOf(index: PostgresVecIndex): pg.Pool {
  return (index as unknown as { pool: pg.Pool }).pool;
}

async function docFiles(index: PostgresVecIndex): Promise<string[]> {
  const r = await poolOf(index).query<{ file: string; bundle_id: string }>(
    "SELECT file, bundle_id FROM doc_files ORDER BY file",
  );
  return r.rows.map((x) => `${x.file} ${x.bundle_id}`);
}

/** The partition of a set of reader groups, named as `partitionName` names it (ADR 0071). */
function partitionOf(readers: string[]): string {
  const key = readersKeyOf({ bundle_id: "x", readers });
  return `docs_r_${createHash("sha256").update(key).digest("hex").slice(0, 16)}`;
}

/**
 * The partitions of `docs` the statements sent during `fn` read: each
 * statement that names `docs` runs again with EXPLAIN ANALYZE and the same
 * parameters; a partition counts when its node ran at least once.
 */
async function partitionsRead(index: PostgresVecIndex, fn: () => Promise<unknown>): Promise<string[]> {
  const pool = poolOf(index);
  const sent: { sql: string; params: unknown[] }[] = [];
  const original = pool.query.bind(pool);
  const spy = vi.spyOn(pool, "query").mockImplementation(((sql: unknown, params?: unknown[]) => {
    if (typeof sql === "string" && /\bdocs\b/.test(sql)) sent.push({ sql, params: params ?? [] });
    return original(sql as string, params);
  }) as typeof pool.query);
  try {
    await fn();
  } finally {
    spy.mockRestore();
  }
  const read = new Set<string>();
  const walk = (node: Record<string, unknown>): void => {
    const rel = node["Relation Name"];
    if (typeof rel === "string" && rel.startsWith("docs_r_") && Number(node["Actual Loops"]) > 0) read.add(rel);
    for (const child of (node.Plans as Record<string, unknown>[] | undefined) ?? []) walk(child);
  };
  for (const s of sent) {
    const r = await pool.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${s.sql}`, s.params);
    const plan = (r.rows[0] as { "QUERY PLAN": { Plan: Record<string, unknown> }[] })["QUERY PLAN"][0]!.Plan;
    walk(plan);
  }
  return [...read].sort();
}

describe("doc_files (ADR 0074)", () => {
  it("names the bundle of every file with sections; a file whose last section goes leaves it", async () => {
    const index = await written();
    expect(await docFiles(index)).toEqual([
      "bundles/a/n1.md bnd_a",
      "bundles/b/n2.md bnd_b",
      "bundles/c/n1.md bnd_c",
      "bundles/c/n2.md bnd_c",
      "bundles/d/n1.md bnd_d",
    ]);
    // One of two sections removed: the file stays; both: it goes.
    await index.remove([{ file: "bundles/c/n1.md", section_id: "sec-c-1-1" }]);
    expect(await docFiles(index)).toContain("bundles/c/n1.md bnd_c");
    await index.remove([{ file: "bundles/c/n1.md", section_id: "sec-c-1" }]);
    expect(await docFiles(index)).not.toContain("bundles/c/n1.md bnd_c");
    // A note removed by the index service's pass.
    await index.applyChanges({ notes: [], removed: ["bundles/d/n1.md"], commit: "c2" });
    expect(await docFiles(index)).not.toContain("bundles/d/n1.md bnd_d");
    // A full pass empties it with the sections.
    await index.applyChanges({ notes: [note("a", 1)], removed: [], commit: "c3", replaceAll: true });
    expect(await docFiles(index)).toEqual(["bundles/a/n1.md bnd_a"]);
  });
});

describe("edge ends and lookups read only their partitions (ADR 0074)", () => {
  it("outlinks resolves far ends in two partitions, reading only those two", async () => {
    const index = await written();
    const hits = await index.outlinks("bundles/a/n1.md", "sec-a-1");
    expect(hits.map((h) => `${h.section_id} ${h.title ?? "-"} ${h.dangling}`).sort()).toEqual([
      "sec-b-2 Abschnitt b 2 false",
      "sec-c-1 Abschnitt c 1 false",
    ]);
    const read = await partitionsRead(index, () => index.outlinks("bundles/a/n1.md", "sec-a-1"));
    expect(read).toEqual([partitionOf(["planung"]), partitionOf(["statik"])].sort());
  });

  it("a far end whose note is gone is dangling, and nothing is read for it", async () => {
    const index = await written();
    await index.applyChanges({ notes: [], removed: ["bundles/c/n1.md"], commit: "c2" });
    const hits = await index.outlinks("bundles/a/n1.md", "sec-a-1");
    expect(hits.find((h) => h.section_id === "sec-c-1")?.dangling).toBe(true);
    expect(hits.find((h) => h.section_id === "sec-b-2")?.dangling).toBe(false);
  });

  it("lookupSection with a bundle reads its partition only; in another bundle it finds nothing", async () => {
    const index = await written();
    expect((await index.lookupSection("sec-c-2", "bnd_c"))?.file).toBe("bundles/c/n2.md");
    expect(await index.lookupSection("sec-c-2", "bnd_a")).toBeUndefined();
    expect(await index.lookupSection("sec-c-2", "bnd_unknown")).toBeUndefined();
    // Without the bundle, as before: anywhere.
    expect((await index.lookupSection("sec-c-2"))?.file).toBe("bundles/c/n2.md");
    const read = await partitionsRead(index, () => index.lookupSection("sec-c-2", "bnd_c"));
    expect(read).toEqual([partitionOf(["statik"])]);
  });

  it("in a filtering space, both ends must be held, and the check reads only the ends' partitions", async () => {
    const index = await written({ hideEdgesToMissing: true });
    const hits = await index.outlinks("bundles/a/n1.md", "sec-a-1");
    expect(hits.map((h) => h.section_id).sort()).toEqual(["sec-b-2", "sec-c-1"]);
    const read = await partitionsRead(index, () => index.outlinks("bundles/a/n1.md", "sec-a-1"));
    // a and b ([planung]) and c ([statik]); d's partition holds no end.
    expect(read).toEqual([partitionOf(["planung"]), partitionOf(["statik"])].sort());
    // A far end not held here is left out, not shown as dangling.
    await index.applyChanges({ notes: [], removed: ["bundles/c/n1.md"], commit: "c2" });
    expect((await index.outlinks("bundles/a/n1.md", "sec-a-1")).map((h) => h.section_id)).toEqual(["sec-b-2"]);
    // An asked section not held here shows no edge at all (E5-a §3.1).
    expect(await index.backlinks("bundles/c/n1.md", "sec-c-1")).toEqual([]);
    expect(await index.backlinks("bundles/b/n2.md", "sec-b-2")).toHaveLength(1);
  });
});
