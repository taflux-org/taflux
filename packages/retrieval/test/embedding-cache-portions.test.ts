import type { EmbedderPort } from "@taflux/knowledge-store";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { CachingEmbedder } from "../src/embedding-cache.js";
import { freshTestDatabase, type TestDatabase } from "../src/testing.js";

/**
 * Tripwire: the vector cache writes each portion's vectors before it asks
 * the model for the next portion.
 *
 * Why: in one call, every vector stays in memory until the last one is
 * computed. A first pass over some 10 000 sections with the real model is
 * an hour in which the table gains no row, nobody can see how far it is,
 * and a stop loses all of it (src/embedding-cache.ts, `embed`).
 */

/** Vectors from the text's number; fails on the call named `failOn`. */
class StubEmbedder implements EmbedderPort {
  readonly dimension = 3;
  readonly identity = "stub";
  readonly calls: string[][] = [];
  constructor(private readonly failOn?: number) {}
  async embed(texts: string[]): Promise<number[][]> {
    this.calls.push(texts);
    if (this.calls.length === this.failOn) throw new Error("model stopped");
    return texts.map((t) => [Number(t.slice(1)) + 1, 0, 0]);
  }
}

const TEXTS = ["t0", "t1", "t2", "t3", "t4"];
const dbs: TestDatabase[] = [];
const open: CachingEmbedder[] = [];

async function rows(db: TestDatabase): Promise<number> {
  const c = new pg.Client({ connectionString: db.url });
  await c.connect();
  try {
    const r = await c.query("SELECT count(*)::int AS n FROM cache.embeddings");
    return (r.rows[0] as { n: number }).n;
  } finally {
    await c.end();
  }
}

afterAll(async () => {
  for (const e of open) await e.close().catch(() => undefined);
  for (const db of dbs) await db.drop().catch(() => undefined);
});

describe("the vector cache writes in portions", () => {
  it("keeps the vectors of the portions done when the model stops, and asks only for the rest", async () => {
    const db = await freshTestDatabase("ec");
    dbs.push(db);

    // The model stops at its second call: the first portion (two texts)
    // is in the table, the second is not.
    const failing = new StubEmbedder(2);
    const first = new CachingEmbedder(failing, db.url, { portion: 2 });
    open.push(first);
    await expect(first.embed(TEXTS, "document")).rejects.toThrow(/model stopped/);
    expect(failing.calls).toEqual([
      ["t0", "t1"],
      ["t2", "t3"],
    ]);
    expect(await rows(db)).toBe(2);

    // The next pass asks the model for the three texts not yet there, in
    // portions, and returns all five vectors in the order asked.
    const model = new StubEmbedder();
    const second = new CachingEmbedder(model, db.url, { portion: 2 });
    open.push(second);
    const vectors = await second.embed(TEXTS, "document");
    expect(model.calls).toEqual([["t2", "t3"], ["t4"]]);
    expect(vectors.map((v) => v[0])).toEqual([1, 2, 3, 4, 5]);
    expect(await rows(db)).toBe(5);
    expect(second.lastStats).toEqual({ asked: 5, computed: 3 });
  });
});
