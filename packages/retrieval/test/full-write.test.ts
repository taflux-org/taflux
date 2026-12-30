import type { IndexEntry } from "@taflux/knowledge-store";
import type pg from "pg";
import { describe, expect, it } from "vitest";

import { HashingEmbedder } from "../src/index.js";
import { BULK_INDEXES, type NoteRows, type PostgresVecIndex } from "../src/postgres-index.js";
import { pgIndex } from "./pg-index.js";

/**
 * A full pass written in portions (ADR 0067): one
 * transaction empties the tables, takes the notes portion by portion and
 * moves the marker at the end, so the index service does not hold every
 * note at once (5.7 GB at 100 000 notes).
 *
 * Both sides: what is written in portions is there after `finish`, the
 * old rows are gone, and a reader saw the old rows until then; after
 * `abort` nothing of the pass stays, the old rows and the marker do. Into
 * an empty database the costly indexes are built at the end, as with
 * `applyChanges` (ADR 0058).
 */

function entry(file: string, section_id: string, body: string): IndexEntry {
  return {
    file,
    section_id,
    title: section_id,
    body,
    classification: "internal",
    classification_confirmed: true,
    validity: "current",
    trust: "confirmed",
    trust_admits_cloud: true,
    depth: 1,
  };
}

const note = (file: string, id: string, body: string, to?: string): NoteRows => ({
  file,
  entries: [entry(file, id, body)],
  edges: to
    ? [
        {
          src_file: file,
          src_id: id,
          rel: "betrifft",
          dst_file: to.split("#")[0]!,
          dst_id: to.split("#")[1]!,
          origin: "text",
        },
      ]
    : [],
});

function poolOf(index: PostgresVecIndex): pg.Pool {
  return (index as unknown as { pool: pg.Pool }).pool;
}

async function held(index: PostgresVecIndex): Promise<{ docs: string[]; edges: number }> {
  const docs = await poolOf(index).query<{ s: string }>("SELECT file || '#' || section_id AS s FROM docs ORDER BY 1");
  const edges = await poolOf(index).query<{ n: number }>("SELECT count(*)::int AS n FROM edges");
  return { docs: docs.rows.map((r) => r.s), edges: edges.rows[0]!.n };
}

async function oids(index: PostgresVecIndex): Promise<string[]> {
  const out: string[] = [];
  for (const name of BULK_INDEXES) {
    const r = await poolOf(index).query<{ oid: string }>("SELECT to_regclass($1)::oid::text AS oid", [name]);
    out.push(r.rows[0]!.oid);
  }
  return out;
}

describe("a full pass written in portions (ADR 0067)", () => {
  it("writes every portion in one transaction; a reader sees the old rows until the end", async () => {
    const index = await pgIndex({ embedder: new HashingEmbedder(16) });
    await (index as unknown as { ready: Promise<void> }).ready;
    const before = await oids(index);

    // Into the empty database, in two portions; an edge into the second.
    const first = await index.beginFullWrite();
    await first.add([note("a.md", "sec-a1", "Fluchtwege", "b.md#sec-b1")]);
    await first.add([note("b.md", "sec-b1", "Notausgänge")]);
    await first.finish({ commit: "c1" });
    expect(await index.indexedCommit()).toBe("c1");
    expect(await held(index)).toEqual({ docs: ["a.md#sec-a1", "b.md#sec-b1"], edges: 1 });
    // Empty before: the indexes were built anew at the end (ADR 0058).
    expect(await oids(index)).not.toEqual(before);
    const built = await oids(index);

    // Into a database with content: the old rows go, a reader sees them until the commit.
    const second = await index.beginFullWrite();
    await second.add([note("c.md", "sec-c1", "Brandabschnitte")]);
    expect(await held(index)).toEqual({ docs: ["a.md#sec-a1", "b.md#sec-b1"], edges: 1 });
    await second.finish({ commit: "c2" });
    expect(await index.indexedCommit()).toBe("c2");
    expect(await held(index)).toEqual({ docs: ["c.md#sec-c1"], edges: 0 });
    // With content: the indexes stayed as they were.
    expect(await oids(index)).toEqual(built);
  });

  it("after abort nothing of the pass stays: the old rows and the marker do", async () => {
    const index = await pgIndex({ embedder: new HashingEmbedder(16) });
    await index.applyChanges({
      notes: [note("a.md", "sec-a1", "Fluchtwege")],
      removed: [],
      commit: "c1",
      replaceAll: true,
    });

    const w = await index.beginFullWrite();
    await w.add([note("b.md", "sec-b1", "Notausgänge")]);
    await w.abort();
    expect(await index.indexedCommit()).toBe("c1");
    expect(await held(index)).toEqual({ docs: ["a.md#sec-a1"], edges: 0 });
    // Closed: it takes nothing more.
    await expect(w.add([note("c.md", "sec-c1", "x")])).rejects.toThrow(/closed/);
    // The database is not left locked: the next write goes through.
    await index.applyChanges({ notes: [note("c.md", "sec-c1", "Brandabschnitte")], removed: [], commit: "c2" });
    expect(await index.indexedCommit()).toBe("c2");
  });

  it("a set of reader groups' partition made in a write that rolled back is made again by the next write", async () => {
    const index = await pgIndex({ embedder: new HashingEmbedder(16) });
    const inBundle = (file: string, id: string): NoteRows => ({
      file,
      entries: [{ ...entry(file, id, "Brandschutz"), bundle_id: "bnd_f0f0f0", readers: ["planung"] }],
      edges: [],
    });
    const w = await index.beginFullWrite();
    await w.add([inBundle("x/a.md", "sec-x1")]);
    await w.abort();
    // The process must not take the partition for made: "no partition of
    // relation docs found for row".
    await index.applyChanges({ notes: [inBundle("x/a.md", "sec-x1")], removed: [], commit: "c1" });
    expect(await held(index)).toEqual({ docs: ["x/a.md#sec-x1"], edges: 0 });
  });
});
