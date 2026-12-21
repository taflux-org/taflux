import { BundleMap, type IndexEntry, RoleRegistry, readableBundlesFor } from "@taflux/knowledge-store";
import pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HashingEmbedder } from "../src/index.js";
import type { PostgresVecIndex } from "../src/postgres-index.js";
import { pgIndex } from "./pg-index.js";

/**
 * Tripwire (ADR 0069):
 * a search asks `docs` a FIXED number of statements, however many
 * candidates it has; listing the far ends of edges likewise, however many
 * edges. A statement per candidate, or per file of the table of contents,
 * without the bundle searches every partition each time; with 1 000
 * bundles that alone costs about 5 s per search. A change back to a
 * statement per candidate turns this test red.
 *
 * In the same test, the other side: the hits are complete (bodies of the
 * best three, a table of contents per hit file in document order) and
 * nothing of a bundle the asker may not read comes back.
 */

const map = new BundleMap(
  [
    { path: "b/open1", bundle_id: "bnd_open1", readers: ["everyone"] },
    { path: "b/open2", bundle_id: "bnd_open2", readers: ["everyone"] },
    { path: "b/closed", bundle_id: "bnd_closed", readers: ["curators"] },
  ],
  new RoleRegistry({ curators: ["human"] }),
);
const AGENT = readableBundlesFor(map, "agent");

function entry(bundle: string, n: number, section: number): IndexEntry {
  return {
    file: `b/${bundle}/n${n}.md`,
    section_id: `sec-${bundle}-${n}-${section}`,
    title: `${bundle} ${n} ${section}`,
    body: `zebra crossing ${bundle} ${n} ${section}`,
    classification: "internal",
    classification_confirmed: true,
    validity: "current",
    trust: "confirmed",
    trust_admits_cloud: true,
    depth: 1,
    bundle: `b/${bundle}`,
    bundle_id: `bnd_${bundle}`,
    readers: map.readersOf(`b/${bundle}`),
  };
}

/** `notes` notes per readable bundle, two sections each; the closed bundle as large. */
function corpus(notes: number): IndexEntry[] {
  const out: IndexEntry[] = [];
  for (const bundle of ["open1", "open2", "closed"]) {
    for (let n = 0; n < notes; n++) out.push(entry(bundle, n, 1), entry(bundle, n, 2));
  }
  return out;
}

/** The SQL statements on `docs` that `run` sends. */
async function docsStatements(run: () => Promise<unknown>): Promise<string[]> {
  const seen: string[] = [];
  const proto = pg.Pool.prototype as unknown as { query: (...a: unknown[]) => unknown };
  const orig = proto.query;
  const spy = vi.spyOn(proto, "query").mockImplementation(function (this: unknown, ...a: unknown[]) {
    const q = a[0];
    const text =
      typeof q === "string"
        ? q
        : q && typeof q === "object" && "text" in q
          ? String((q as { text: unknown }).text)
          : "";
    if (/\bdocs\b/.test(text)) seen.push(text.replace(/\s+/g, " ").trim());
    return orig.apply(this, a);
  });
  try {
    await run();
  } finally {
    spy.mockRestore();
  }
  return seen;
}

async function indexWith(notes: number): Promise<PostgresVecIndex> {
  const index = await pgIndex({ embedder: new HashingEmbedder(64) });
  await index.rebuild(corpus(notes));
  return index;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a search reads its candidates with a fixed number of statements", () => {
  it("as many statements with few candidates as with many; hits complete, nothing unreadable", async () => {
    const few = await indexWith(1); // 2 readable notes, 4 readable sections
    const many = await indexWith(12); // 24 readable notes, 48 readable sections
    const ask = (index: PostgresVecIndex) => index.query("zebra crossing", { bundles: AGENT, limit: 10 });

    // Warm: the first call of an index creates its schema.
    await ask(few);
    await ask(many);
    let fewHits: Awaited<ReturnType<typeof ask>> | undefined;
    let manyHits: Awaited<ReturnType<typeof ask>> | undefined;
    const fewSql = await docsStatements(async () => {
      fewHits = await ask(few);
    });
    const manySql = await docsStatements(async () => {
      manyHits = await ask(many);
    });

    // The decision: the number of statements does not grow with the
    // candidates (4 against 48) nor with the files of the hits (2 against 10).
    expect(manyHits!.hits.length).toBe(10);
    expect(fewHits!.hits.length).toBe(4);
    expect(manySql.length).toBe(fewSql.length);
    // Every statement on docs names bundles (the condition on the rows,
    // ADR 0009) and reader circles (the partitions to read, ADR 0071): no
    // statement per candidate searching every partition.
    for (const sql of manySql) expect(sql).toMatch(/bundle_id = ANY/);
    for (const sql of manySql) expect(sql).toMatch(/readers_key = ANY/);

    for (const res of [fewHits!, manyHits!]) {
      // Nothing from the closed bundle, neither as hit nor in the contents.
      expect(res.hits.filter((h) => h.file.startsWith("b/closed/"))).toEqual([]);
      expect(res.toc.filter((t) => t.file.startsWith("b/closed/"))).toEqual([]);
      // The best three carry their bodies, the rest not.
      expect(res.hits.slice(0, 3).every((h) => typeof h.body === "string" && h.body.includes("zebra"))).toBe(true);
      expect(res.hits.slice(3).every((h) => h.body === undefined)).toBe(true);
      // One table of contents per hit file, with both sections in order.
      const files = [...new Set(res.hits.map((h) => h.file))];
      expect(res.toc.map((t) => t.file)).toEqual(files);
      for (const t of res.toc) {
        const stem = t.file.replace(/^b\/(\w+)\/n(\d+)\.md$/, "sec-$1-$2");
        expect(t.sections.map((s) => s.section_id)).toEqual([`${stem}-1`, `${stem}-2`]);
      }
    }
  });

  it("the far ends of edges: as many statements for one edge as for twenty, each end resolved", async () => {
    const index = await indexWith(12);
    const src = { file: "b/open1/n0.md", id: "sec-open1-0-1" };
    const edgesTo = (targets: { file: string; id: string }[]) =>
      targets.map((t) => ({
        src_file: src.file,
        src_id: src.id,
        rel: "see_also",
        dst_file: t.file,
        dst_id: t.id,
        origin: "stored",
        state: "proposed",
      }));
    const targets = Array.from({ length: 20 }, (_, i) => ({
      file: `b/open2/n${i % 12}.md`,
      id: `sec-open2-${i % 12}-${i < 12 ? 1 : 2}`,
    }));

    await index.upsertEdges([src.file], edgesTo(targets.slice(0, 1)));
    await index.outlinks(src.file, src.id);
    const oneSql = await docsStatements(() => index.outlinks(src.file, src.id));
    const one = await index.outlinks(src.file, src.id);

    await index.upsertEdges([src.file], edgesTo(targets));
    const twentySql = await docsStatements(() => index.outlinks(src.file, src.id));
    const twenty = await index.outlinks(src.file, src.id);

    expect(one).toHaveLength(1);
    expect(twenty).toHaveLength(20);
    expect(twentySql.length).toBe(oneSql.length);
    // The useful side: every far end got its title and state.
    for (const e of twenty) {
      expect(e.dangling).toBe(false);
      expect(e.title).toBe(e.section_id.replace(/^sec-(\w+)-(\d+)-(\d)$/, "$1 $2 $3"));
      expect(e.validity).toBe("current");
    }
  });
});
