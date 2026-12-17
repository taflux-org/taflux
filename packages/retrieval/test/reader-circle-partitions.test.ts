import { describe, it, expect } from "vitest";
import type pg from "pg";

import {
  BundleMap,
  RoleRegistry,
  readableBundlesFor,
  type IndexEntry,
  type Person,
} from "@taflux/knowledge-store";

import { HashingEmbedder } from "../src/index.js";
import { readersKeyOf, type NoteRows, type PostgresVecIndex } from "../src/postgres-index.js";
import { pgIndex } from "./pg-index.js";

/**
 * ADR 0071: the search table `docs` is partitioned by the reader circle of
 * a section's bundle (`readers_key`), and `bundle_circles` says under which
 * circle each bundle's rows lie. A search takes the readable bundles from
 * the manifests and the partitions from `bundle_circles`.
 *
 * Both sides in each test: what a person may read is found, and what she
 * may not read is not, also while rows still lie under an old circle.
 */

const ROLES = new RoleRegistry({ planung: [], statik: [] });
const PLANER: Person = { id: "p", name: "Planerin", groups: ["planung"] };
const STATIKER: Person = { id: "s", name: "Statiker", groups: ["statik"] };

function mapWith(readers: { a: string[]; b: string[]; c: string[] }): BundleMap {
  return new BundleMap(
    [
      { path: "bundles/a", bundle_id: "bnd_a", readers: readers.a },
      { path: "bundles/b", bundle_id: "bnd_b", readers: readers.b },
      { path: "bundles/c", bundle_id: "bnd_c", readers: readers.c },
    ],
    ROLES,
  );
}
const BEFORE = mapWith({ a: ["planung"], b: ["planung"], c: ["statik"] });
/** Bundle b moved to the circle of c. */
const AFTER = mapWith({ a: ["planung"], b: ["statik"], c: ["statik"] });

function note(map: BundleMap, bundle: "a" | "b" | "c", n: number): NoteRows {
  const file = `bundles/${bundle}/n${n}.md`;
  const entry: IndexEntry = {
    file,
    section_id: `sec-${bundle}-${n}`,
    title: `Treppenhaus ${bundle} ${n}`,
    body: `Brandschutz im Treppenhaus, Bundle ${bundle}, Notiz ${n}`,
    classification: "internal",
    classification_confirmed: true,
    validity: "current",
    trust: "confirmed",
    trust_admits_cloud: true,
    depth: 1,
    bundle: `bundles/${bundle}`,
    bundle_id: `bnd_${bundle}`,
    readers: map.readersOf(`bundles/${bundle}`),
  };
  return { file, entries: [entry], edges: [] };
}

function poolOf(index: PostgresVecIndex): pg.Pool {
  return (index as unknown as { pool: pg.Pool }).pool;
}

async function partitions(index: PostgresVecIndex): Promise<number> {
  const r = await poolOf(index).query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_inherits i JOIN pg_class p ON p.oid = i.inhparent
      WHERE p.relname = 'docs'`,
  );
  return r.rows[0]!.n;
}

async function circles(index: PostgresVecIndex): Promise<string[]> {
  const r = await poolOf(index).query<{ bundle_id: string; readers_key: string }>(
    "SELECT bundle_id, readers_key FROM bundle_circles",
  );
  return r.rows.map((x) => `${x.bundle_id} ${x.readers_key}`).sort();
}

async function found(index: PostgresVecIndex, map: BundleMap, who: Person): Promise<string[]> {
  const res = await index.query("Brandschutz Treppenhaus", {
    bundles: readableBundlesFor(map, who),
    limit: 20,
  });
  return [...new Set(res.hits.map((h) => h.file.split("/")[1]!))].sort();
}

async function written(map: BundleMap): Promise<PostgresVecIndex> {
  const index = await pgIndex({ embedder: new HashingEmbedder(16) });
  await index.applyChanges({
    notes: (["a", "b", "c"] as const).flatMap((b) => [note(map, b, 1), note(map, b, 2)]),
    removed: [],
    commit: "c1",
    replaceAll: true,
  });
  return index;
}

describe("the key of a reader circle", () => {
  it("is the same for the same groups in any order and with doubles; '' outside every bundle", () => {
    const key = readersKeyOf({ bundle_id: "bnd_x", readers: ["statik", "planung", "statik"] });
    expect(key).toBe('["planung","statik"]');
    expect(readersKeyOf({ bundle_id: "bnd_y", readers: ["planung", "statik"] })).toBe(key);
    expect(readersKeyOf({})).toBe("");
    expect(readersKeyOf({ bundle_id: "" })).toBe("");
  });

  it("refuses an entry of a bundle without its readers (fail-closed, loud)", () => {
    expect(() => readersKeyOf({ bundle_id: "bnd_x" })).toThrow(/no readers/);
    expect(() => readersKeyOf({ bundle_id: "bnd_x", readers: [] })).toThrow(/no readers/);
  });
});

describe("partitions by reader circle (ADR 0071)", () => {
  it("bundles of one circle share a partition; each person finds exactly her bundles", async () => {
    const index = await written(BEFORE);
    // a and b share the circle [planung], c has its own.
    expect(await partitions(index)).toBe(2);
    expect(await circles(index)).toEqual([
      'bnd_a ["planung"]',
      'bnd_b ["planung"]',
      'bnd_c ["statik"]',
    ]);
    expect(await found(index, BEFORE, PLANER)).toEqual(["a", "b"]);
    expect(await found(index, BEFORE, STATIKER)).toEqual(["c"]);
  });

  it("a bundle whose circle changed is rewritten into the new partition, and the old circle leaves bundle_circles", async () => {
    const index = await written(BEFORE);
    // What the index service does after a manifest change (ADR 0055): the
    // bundle's notes anew, with the new readers.
    await index.applyChanges({ notes: [note(AFTER, "b", 1), note(AFTER, "b", 2)], removed: [], commit: "c2" });
    expect(await circles(index)).toEqual([
      'bnd_a ["planung"]',
      'bnd_b ["statik"]',
      'bnd_c ["statik"]',
    ]);
    const old = await poolOf(index).query(
      `SELECT 1 FROM docs WHERE readers_key = '["planung"]' AND bundle_id = ANY($1::text[])`,
      [["bnd_b"]],
    );
    expect(old.rowCount).toBe(0);
    expect(await found(index, AFTER, STATIKER)).toEqual(["b", "c"]);
    expect(await found(index, AFTER, PLANER)).toEqual(["a"]);
  });

  it("before the index service has run, a changed bundle is found under its old circle, and nothing else of that circle", async () => {
    // The manifest says b is read by `statik`; the rows of b still lie in
    // the partition of [planung], beside a. The statiker reads b (from the
    // manifest) and finds it through `bundle_circles`; a, in the same
    // partition, stays hidden from him by the bundle condition.
    const index = await written(BEFORE);
    expect(await found(index, AFTER, STATIKER)).toEqual(["b", "c"]);
    // And the planer, who no longer reads b, does not find it although its
    // rows lie in her circle's partition.
    expect(await found(index, AFTER, PLANER)).toEqual(["a"]);
  });

  it("a bundle whose last note is removed leaves bundle_circles; the others stay", async () => {
    const index = await written(BEFORE);
    await index.applyChanges({ notes: [], removed: ["bundles/c/n1.md", "bundles/c/n2.md"], commit: "c2" });
    expect(await circles(index)).toEqual(['bnd_a ["planung"]', 'bnd_b ["planung"]']);
    await index.remove([{ file: "bundles/b/n1.md", section_id: "sec-b-1" }]);
    expect(await circles(index)).toEqual(['bnd_a ["planung"]', 'bnd_b ["planung"]']);
    await index.remove([{ file: "bundles/b/n2.md", section_id: "sec-b-2" }]);
    expect(await circles(index)).toEqual(['bnd_a ["planung"]']);
  });
});
