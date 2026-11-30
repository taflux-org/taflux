import { describe, it, expect } from "vitest";
import type pg from "pg";

import { BundleMap, readableBundlesFor, type IndexEntry } from "@taflux/knowledge-store";

import { HashingEmbedder } from "../src/index.js";
import { BULK_INDEXES, type PostgresVecIndex } from "../src/postgres-index.js";
import { pgIndex } from "./pg-index.js";

/**
 * An empty database is loaded without its four costly indexes, which are
 * built once at the end of the same transaction (ADR 0058, decided
 * 2026-11-29): at 10 000 notes 11.8 s to write the search index with them
 * kept up row by row, 4.3 s this way. Only when empty: dropping an index
 * locks the table, and a database with content must keep answering
 * searches from its old rows during a full pass.
 *
 * Both sides: into an empty database the indexes are built anew (other
 * object ids) and exactly as declared (same definitions), and the word
 * search finds the rows; into a database with content a full pass leaves
 * them as they are (same object ids).
 */

const UNBUNDLED = readableBundlesFor(new BundleMap([]), "agent");

function entry(over: Partial<IndexEntry> & { section_id: string }): IndexEntry {
  return {
    file: "a.md",
    title: over.section_id,
    body: "",
    classification: "internal",
    classification_confirmed: true,
    validity: "current",
    trust: "confirmed",
    trust_admits_cloud: true,
    depth: 1,
    ...over,
  };
}

async function indexes(index: PostgresVecIndex): Promise<{ def: string; oid: string }[]> {
  const pool = (index as unknown as { pool: pg.Pool }).pool;
  const out: { def: string; oid: string }[] = [];
  for (const name of BULK_INDEXES) {
    const r = await pool.query<{ def: string; oid: string }>(
      "SELECT pg_get_indexdef(to_regclass($1)) AS def, to_regclass($1)::oid::text AS oid",
      [name],
    );
    out.push(r.rows[0]!);
  }
  return out;
}

const notes = (word: string) => [
  {
    file: "a.md",
    entries: [entry({ section_id: "sec-a1", title: "Fluchtwege", body: `Die Länge der ${word}.` })],
    edges: [],
  },
];

describe("indexes built after loading an empty database (ADR 0058)", () => {
  it("empty: built anew as declared, and the word search finds; with content: left as they are", async () => {
    const index = await pgIndex({ embedder: new HashingEmbedder(16) });
    await (index as unknown as { ready: Promise<void> }).ready;
    const declared = await indexes(index);
    // The premise: all four exist before the first load.
    expect(declared.every((x) => x.def !== null)).toBe(true);

    await index.applyChanges({ notes: notes("Rettungswege"), removed: [], commit: "c1", replaceAll: true });
    const afterEmpty = await indexes(index);
    expect(afterEmpty.map((x) => x.def)).toEqual(declared.map((x) => x.def));
    expect(afterEmpty.map((x) => x.oid)).not.toEqual(declared.map((x) => x.oid));
    const { explain } = await index.explainQuery("Rettungswege", { bundles: UNBUNDLED, rerank: false });
    expect(explain.candidates.filter((c) => c.ftsRank !== undefined).map((c) => c.section_id)).toEqual(["sec-a1"]);

    await index.applyChanges({ notes: notes("Notausgänge"), removed: [], commit: "c2", replaceAll: true });
    expect((await indexes(index)).map((x) => x.oid)).toEqual(afterEmpty.map((x) => x.oid));
  });
});
