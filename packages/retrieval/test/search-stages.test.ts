import { describe, it, expect, afterEach, vi } from "vitest";

import type {
  EmbedKind,
  EmbedderPort,
  IndexEntry,
  RerankerPort,
} from "@taflux/knowledge-store";
import {
  PostgresVecIndex,
  HashingEmbedder,
  LlamaServerEmbedder,
  HttpReranker,
  rerankHead,
  rerankWanted,
  RERANK_WHEN_VALUES,
  type RerankWhen,
  rescore,
  coarseOf,
  normalize,
  vectorLayout,
} from "../src/index.js";
import { pgIndex, pgIndexOn } from "./pg-index.js";
import { BundleMap, readableBundlesFor } from "@taflux/knowledge-store";

// These tests index no bundle manifests: every entry belongs to no bundle,
// and in a tree without bundles everything is readable (readableBundlesFor).
const UNBUNDLED = readableBundlesFor(new BundleMap([]), "agent");

/**
 * The search stages added 2026-11-15 (Übergabe «Betrieb und Suche», Teil B):
 * cosine in the SQLite file, the shortened (MRL) search vector with exact
 * re-scoring, the request instruction of Qwen3-Embedding, and the reranker
 * that orders hits but never decides what counts as touched.
 */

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

/**
 * Hand-placed vectors keyed by a marker word in the text. The markers are
 * nonsense words, so the keyword arm cannot match them by accident; every
 * test below is about the vector arm alone.
 */
class PlacedEmbedder implements EmbedderPort {
  readonly calls: { texts: string[]; kind: EmbedKind | undefined }[] = [];
  constructor(
    readonly dimension: number,
    private readonly vectors: Record<string, number[]>,
    readonly truncatable = false,
    readonly identity = "placed",
  ) {}
  async embed(texts: string[], kind?: EmbedKind): Promise<number[][]> {
    this.calls.push({ texts, kind });
    return texts.map((t) => {
      for (const [key, v] of Object.entries(this.vectors)) {
        if (t.includes(key)) return v;
      }
      const zero = new Array<number>(this.dimension).fill(0);
      zero[this.dimension - 1] = 1;
      return zero;
    });
  }
}

/** A vector of length `n` with the given positions set. */
function at(n: number, values: Record<number, number>): number[] {
  const v = new Array<number>(n).fill(0);
  for (const [i, x] of Object.entries(values)) v[Number(i)] = x;
  return v;
}

let index: PostgresVecIndex | undefined;
afterEach(() => {
  index = undefined;
  vi.unstubAllGlobals();
});

describe("the index compares by angle, not by length (finding 2026-11-15)", () => {
  it("a long vector pointing the right way beats a short one pointing elsewhere", async () => {
    // Before: vec0 without `distance_metric` measured straight-line distance
    // (L2). A = [10, 1] points almost exactly along the request [1, 0] but
    // is far away; B = [0.5, 0.5] is close but at 45°. L2 put B first,
    // cosine puts A first — and Postgres has always used cosine.
    index = await pgIndex({
      embedder: new PlacedEmbedder(2, {
        qqzrequest: [1, 0],
        qqzalpha: [10, 1],
        qqzbeta: [0.5, 0.5],
      }),
    });
    await index.rebuild([
      entry({ section_id: "sec-a", title: "qqzalpha" }),
      entry({ section_id: "sec-b", title: "qqzbeta" }),
    ]);
    const res = await index.query("qqzrequest", { bundles: UNBUNDLED, limit: 2 });
    expect(res.hits.map((h) => h.section_id)).toEqual(["sec-a", "sec-b"]);
  });
});

describe("shortened search vector with exact re-scoring (MRL)", () => {
  // 64 numbers, the first 32 kept for the coarse pass. A agrees with the
  // request mostly in the second half, B only in the first:
  //   coarse cosine: B 1.0 > A 0.6      full cosine: A 0.82 > B 0.5
  const N = 64;
  const vectors = {
    qqzrequest: at(N, { 0: 1, 32: 1 }),
    qqzalpha: at(N, { 0: 0.6, 1: 0.8, 32: 2 }),
    qqzbeta: at(N, { 0: 1, 33: 1 }),
  };
  const corpus = [
    entry({ section_id: "sec-a", title: "qqzalpha" }),
    entry({ section_id: "sec-b", title: "qqzbeta" }),
  ];

  it("the coarse pass is really shortened, and re-scoring repairs its order", async () => {
    // Two halves together (docs/arbeitsweise.md#tfx-277dd97): with no room
    // to re-score
    // (one candidate, oversample 1) the coarse winner B comes back — proof
    // that the search ran on 32 numbers; with room (oversample 4) the full
    // vector puts A first.
    const narrow = await pgIndex({
      embedder: new PlacedEmbedder(N, vectors, true),
      coarseDimension: 32,
      oversample: 1,
      poolSize: 1,
    });
    await narrow.rebuild(corpus);
    expect((await narrow.query("qqzrequest", { bundles: UNBUNDLED, limit: 1 })).hits[0]?.section_id).toBe(
      "sec-b",
    );
    await narrow.close();

    index = await pgIndex({
      embedder: new PlacedEmbedder(N, vectors, true),
      coarseDimension: 32,
      oversample: 4,
      poolSize: 1,
    });
    await index.rebuild(corpus);
    expect((await index.query("qqzrequest", { bundles: UNBUNDLED, limit: 1 })).hits[0]?.section_id).toBe(
      "sec-a",
    );
  });

  it("the measuring aid reports the full vector's cosine, with and without the editor's filter", async () => {
    // The two vector queries the search can take with a shortened vector:
    // the coarse pass re-ordered by the full vector, and (`only`) the full
    // vector directly. Both must report the full cosine, the number the
    // order rests on, not the coarse one (B would show 1.0).
    index = await pgIndex({
      embedder: new PlacedEmbedder(N, vectors, true),
      coarseDimension: 32,
      oversample: 4,
    });
    await index.rebuild(corpus);
    const only = corpus.map((e) => ({ file: e.file, section_id: e.section_id }));
    for (const opts of [{ bundles: UNBUNDLED }, { bundles: UNBUNDLED, only }]) {
      const { explain } = await index.explainQuery("qqzrequest", opts);
      const by = new Map(explain.candidates.map((c) => [c.section_id, c.cosine]));
      expect(by.get("sec-a")).toBeCloseTo(2.6 / Math.sqrt(10), 2);
      expect(by.get("sec-b")).toBeCloseTo(0.5, 2);
    }
  });

  it("classify reads the re-scored order too, so 'touched' rests on the full vector", async () => {
    // A secret section that wins only on the full vector must still count
    // as touched; a coarse-only cut would miss it. Both arms must find it
    // for the cut (RRF 0.02 = found by both), so its title carries the
    // request word as well.
    index = await pgIndex({
      embedder: new PlacedEmbedder(N, vectors, true),
      coarseDimension: 32,
      oversample: 4,
    });
    await index.rebuild([
      entry({ section_id: "sec-a", title: "qqzalpha budget", classification: "secret" }),
      entry({ section_id: "sec-b", title: "qqzbeta" }),
    ]);
    const match = await index.classify({ text: "qqzrequest budget", limit: 1 });
    expect(match).toEqual({ classification: "secret", matched: 1, fail_closed: false });
  });

  it("refuses a shortened vector for a model not trained for it", () => {
    // The constructor refuses before it opens a connection.
    expect(
      () =>
        new PostgresVecIndex({
          embedder: new HashingEmbedder(64),
          coarseDimension: 32,
          url: "postgres://unused@127.0.0.1:1/unused",
        }),
    ).toThrow(/MRL/);
    // Asking for the full length or more is no shortening, and allowed.
    expect(vectorLayout(new HashingEmbedder(64), 64)).toEqual({
      full: 64,
      coarse: 64,
      oversample: 4,
    });
  });

  it("an index database built with another layout is rebuilt, not reused", async () => {
    {
      const first = await pgIndex({
        embedder: new HashingEmbedder(64, { truncatable: true }),
      });
      await first.rebuild([entry({ section_id: "sec-old", title: "travel" })]);
      await first.close();
      // Same database, now shortened: the old 64-number rows cannot serve a
      // 32-number search. Before 2026-11-15 the table kept its old width
      // (CREATE … IF NOT EXISTS) and failed on the first write. (Until
      // 2026-11-20 the same with a SQLite file.)
      index = pgIndexOn(first, {
        embedder: new HashingEmbedder(64, { truncatable: true }),
        coarseDimension: 32,
      });
      expect((await index.query("travel", { bundles: UNBUNDLED })).hits).toEqual([]);
      await index.upsert([entry({ section_id: "sec-new", title: "travel" })]);
      expect((await index.query("travel", { bundles: UNBUNDLED })).hits.map((h) => h.section_id)).toEqual([
        "sec-new",
      ]);
    }
  });

  it("helpers: coarseOf cuts and re-normalizes; rescore is stable on ties", () => {
    expect(coarseOf([3, 4, 12], 2)).toEqual([0.6, 0.8]);
    expect(normalize([0, 0])).toEqual([0, 0]);
    const same = [1, 0];
    expect(rescore(["x", "y", "z"], [1, 0], () => same, 2)).toEqual(["x", "y"]);
  });
});

describe("requests and sections are embedded differently", () => {
  it("the index asks for 'query' when searching and 'document' when storing", async () => {
    const embedder = new PlacedEmbedder(4, {});
    index = await pgIndex({ embedder });
    await index.rebuild([entry({ section_id: "sec-a" })]);
    await index.query("anything", { bundles: UNBUNDLED });
    await index.classify({ text: "anything" });
    expect(embedder.calls.map((c) => c.kind)).toEqual(["document", "query", "query"]);
  });

  it("Qwen3 template: instruction before a request, nothing before a section", () => {
    const e = new LlamaServerEmbedder({
      url: "http://models/embedding/v1/embeddings",
      model: "qwen3-embedding-4b",
      dimension: 4,
      queryInstruction: "Find the rule",
    });
    // No space after `Query:` — the model card's template, exactly.
    expect(e.prepare("Bahn oder Flug?", "query")).toBe(
      "Instruct: Find the rule\nQuery:Bahn oder Flug?",
    );
    expect(e.prepare("Bahn oder Flug?", "document")).toBe("Bahn oder Flug?");
  });

  it("sends the API key as bearer token when set, and no header without one", async () => {
    // The local llama-server is reachable from every container on the Mac
    // (host.docker.internal reaches 127.0.0.1, checked 2026-11-15); the key
    // is what keeps the others out. Both halves: with a key it goes along,
    // without one no empty header is sent.
    const seen: (string | undefined)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { headers: Record<string, string> }) => {
        seen.push(init.headers["authorization"]);
        return new Response(JSON.stringify({ data: [{ index: 0, embedding: [1, 0] }] }), {
          status: 200,
        });
      }),
    );
    const url = "http://models:8080/v1/embeddings";
    await new LlamaServerEmbedder({ url, model: "m", dimension: 2, apiKey: "s3cret" }).embed(["x"]);
    await new LlamaServerEmbedder({ url, model: "m", dimension: 2 }).embed(["x"]);
    expect(seen).toEqual(["Bearer s3cret", undefined]);
  });

  it("sends batches, restores the answer order, normalizes, and rejects a wrong length", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: string }) => {
        const body = JSON.parse(init.body) as { input: string[] };
        bodies.push(body);
        // Answer in reverse order; `index` says which input is which.
        const data = body.input
          .map((t, i) => ({ index: i, embedding: t === "short" ? [1, 2] : [3, 0, 0, 4] }))
          .reverse();
        return new Response(JSON.stringify({ data }), { status: 200 });
      }),
    );
    const e = new LlamaServerEmbedder({
      url: "http://models/embedding/v1/embeddings",
      model: "m",
      dimension: 4,
      batchSize: 2,
    });
    const out = await e.embed(["a", "b", "c"], "document");
    expect(bodies).toHaveLength(2);
    expect(out).toEqual([
      [0.6, 0, 0, 0.8],
      [0.6, 0, 0, 0.8],
      [0.6, 0, 0, 0.8],
    ]);
    await expect(e.embed(["short"])).rejects.toThrow(/2 numbers, expected 4/);
  });
});

describe("the reranker orders hits and nothing else", () => {
  class FixedReranker implements RerankerPort {
    readonly location = "local" as const;
    calls = 0;
    constructor(private readonly prefer: string) {}
    async rerank(_q: string, documents: string[]): Promise<number[]> {
      this.calls++;
      return documents.map((d) => (d.includes(this.prefer) ? 0.9 : 0.1));
    }
  }

  const corpus = [
    entry({ section_id: "sec-trains", title: "Rail travel", body: "travel by train, travel" }),
    entry({ section_id: "sec-costs", title: "Cost reporting", body: "travel costs" }),
  ];

  it("re-orders the delivered hits but keeps the weak-match signal of the fusion", async () => {
    const plain = await pgIndex({ embedder: new HashingEmbedder(64) });
    await plain.rebuild(corpus);
    const before = await plain.query("travel", { bundles: UNBUNDLED });
    await plain.close();
    expect(before.hits[0]?.section_id).toBe("sec-trains");

    const reranker = new FixedReranker("Cost reporting");
    index = await pgIndex({
      embedder: new HashingEmbedder(64),
      rerank: { reranker, ftsTop: 3, vecTop: 5, when: "always", maxChars: 4000 },
    });
    await index.rebuild(corpus);
    const after = await index.query("travel", { bundles: UNBUNDLED });
    expect(after.hits.map((h) => h.section_id)).toEqual(["sec-costs", "sec-trains"]);
    // Same signal, same scores: the reranker moved the hits, it did not
    // rewrite what the fusion found.
    expect(after.trust_signal).toBe(before.trust_signal);
    expect(new Set(after.hits.map((h) => h.score))).toEqual(
      new Set(before.hits.map((h) => h.score)),
    );
  });

  it("rerank: false in the query skips it", async () => {
    const reranker = new FixedReranker("Cost reporting");
    index = await pgIndex({
      embedder: new HashingEmbedder(64),
      rerank: { reranker, ftsTop: 3, vecTop: 5, when: "always", maxChars: 4000 },
    });
    await index.rebuild(corpus);
    const out = await index.query("travel", { bundles: UNBUNDLED, rerank: false });
    expect(reranker.calls).toBe(0);
    expect(out.hits[0]?.section_id).toBe("sec-trains");
    await index.query("travel", { bundles: UNBUNDLED });
    expect(reranker.calls).toBe(1);
  });

  it("classify and the omission count never call it", async () => {
    const reranker = new FixedReranker("Cost reporting");
    index = await pgIndex({
      embedder: new HashingEmbedder(64),
      rerank: { reranker, ftsTop: 3, vecTop: 5, when: "always", maxChars: 4000 },
    });
    await index.rebuild(corpus);
    await index.classify({ text: "travel" });
    await index.countWithheld({ text: "travel" }, () => false);
    expect(reranker.calls).toBe(0);
  });

  it("a failing reranker leaves the order as it was and says so", async () => {
    const errors: unknown[] = [];
    const broken: RerankerPort = {
      location: "local",
      rerank: async () => {
        throw new Error("down");
      },
    };
    const out = await rerankHead(
      "q",
      ["a", "b", "c"],
      (x) => x,
      () => 1,
      { reranker: broken, ftsTop: 1, vecTop: 1, when: "always", maxChars: 10, onError: (e) => errors.push(e) },
    );
    expect(out).toEqual(["a", "b", "c"]);
    expect(errors).toHaveLength(1);
  });

  it("only the head is re-read, cut to maxChars; the tail keeps its place", async () => {
    const seen: string[][] = [];
    const r: RerankerPort = {
      location: "local",
      rerank: async (_q, docs) => {
        seen.push(docs);
        return docs.map((_d, i) => i); // reverses the head
      },
    };
    const out = await rerankHead("q", ["aaaa", "bbbb", "cccc"], (x) => x, () => 1, {
      reranker: r,
      ftsTop: 1,
      vecTop: 1,
      when: "always",
      maxChars: 2,
    });
    expect(seen).toEqual([["aa", "bb"]]);
    expect(out).toEqual(["bbbb", "aaaa", "cccc"]);
  });

  it("HttpReranker: Cohere format out, scores back in document order, key only when set", async () => {
    const calls: { headers: Record<string, string>; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { headers: Record<string, string>; body: string }) => {
        calls.push({ headers: init.headers, body: JSON.parse(init.body) });
        return new Response(
          JSON.stringify({
            results: [
              { index: 1, relevance_score: 0.8 },
              { index: 0, relevance_score: 0.2 },
            ],
          }),
          { status: 200 },
        );
      }),
    );
    const local = new HttpReranker({ url: "http://models/reranking/v1/rerank", model: "m", location: "local" });
    expect(await local.rerank("q", ["x", "y"])).toEqual([0.2, 0.8]);
    expect(calls[0]!.body).toEqual({ model: "m", query: "q", documents: ["x", "y"], top_n: 2 });
    expect(calls[0]!.headers["authorization"]).toBeUndefined();

    const external = new HttpReranker({
      url: "https://rerank.example/v2/rerank",
      model: "m",
      location: "external",
      apiKey: "k",
    });
    await external.rerank("q", ["x", "y"]);
    expect(calls[1]!.headers["authorization"]).toBe("Bearer k");
  });

  it("HttpReranker: an unscored document is an error, not a silent last place", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ results: [{ index: 0, relevance_score: 0.5 }] }), {
          status: 200,
        }),
      ),
    );
    const r = new HttpReranker({ url: "http://x/v1/rerank", model: "m", location: "local" });
    await expect(r.rerank("q", ["x", "y"])).rejects.toThrow(/every document/);
  });
});

describe("the head the reranker reads: both arms, and when (ADR 0041)", () => {
  /** Scores each text by its place in `prefer`: the first scores highest. */
  function counting(prefer: string[] = []) {
    const seen: string[][] = [];
    const r: RerankerPort = {
      location: "local",
      rerank: async (_q, docs) => {
        seen.push(docs);
        return docs.map((d) => {
          const i = prefer.indexOf(d);
          return i < 0 ? 0 : 100 - i;
        });
      },
    };
    return { r, seen };
  }
  const settings = (r: RerankerPort, when: RerankWhen, ftsTop = 2, vecTop = 3) => ({
    reranker: r,
    ftsTop,
    vecTop,
    when,
    maxChars: 100,
  });
  const arms = (fts: string[], vec: string[]) => ({ keyOf: (x: string) => x, fts, vec });
  const fused = ["a", "b", "c", "d", "e", "f", "g"];

  it("the head is the union of both arms' best, once each, in the fused order", async () => {
    const { r, seen } = counting(["f", "b"]);
    const out = await rerankHead("q", fused, (x) => x, () => 1, settings(r, "always"), arms(["b", "f", "a"], ["f", "d", "b", "g"]));
    // F = b, f (ftsTop 2); V = f, d, b (vecTop 3): head b, d, f.
    expect(seen).toEqual([["b", "d", "f"]]);
    // Re-ordered head first, then the rest in fused order: a literal hit
    // beyond the head (a) stays in the list.
    expect(out).toEqual(["f", "b", "d", "a", "c", "e", "g"]);
  });

  it("only candidates still there count, in both arms", async () => {
    const { r, seen } = counting();
    await rerankHead("q", ["a", "c", "d"], (x) => x, () => 1, settings(r, "always"), arms(["x", "a", "c"], ["y", "d", "a", "c"]));
    // x and y were filtered out: F = a, c; V = d, a, c.
    expect(seen).toEqual([["a", "c", "d"]]);
  });

  for (const [name, fts, vec, expected] of [
    ["same hits, same order", ["a", "b"], ["a", "c", "b"], { always: true, "different-hits": false, "different-order": false }],
    ["same hits, other order", ["a", "b"], ["b", "a", "c"], { always: true, "different-hits": false, "different-order": true }],
    ["different hits", ["a", "e"], ["a", "b", "c"], { always: true, "different-hits": true, "different-order": true }],
  ] as const) {
    it(`${name}: reads by when`, async () => {
      for (const when of RERANK_WHEN_VALUES) {
        expect(rerankWanted(when, fts, vec), when).toBe(expected[when]);
        const { r, seen } = counting();
        const out = await rerankHead("q", fused, (x) => x, () => 1, settings(r, when), arms([...fts], [...vec]));
        expect(seen.length, when).toBe(expected[when] ? 1 : 0);
        // Not read: the fused order stays exactly.
        if (!expected[when]) expect(out).toEqual(fused);
      }
    });
  }

  it("only one arm with hits counts as different hits: every value reads", async () => {
    // «Urlaub»: no literal hit, the vectors alone (corrected 2026-11-24).
    for (const [fts, vec] of [
      [[], ["a", "b"]],
      [["a", "b"], []],
    ] as const) {
      for (const when of RERANK_WHEN_VALUES) {
        expect(rerankWanted(when, fts, vec), when).toBe(true);
        const { r, seen } = counting();
        await rerankHead("q", fused, (x) => x, () => 1, settings(r, when), arms([...fts], [...vec]));
        expect(seen, when).toEqual([["a", "b"]]);
      }
    }
  });

  it("no arm with hits: only always reads (the head is then empty anyway)", () => {
    expect(rerankWanted("always", [], [])).toBe(true);
    expect(rerankWanted("different-hits", [], [])).toBe(false);
    expect(rerankWanted("different-order", [], [])).toBe(false);
  });
});

describe("the measuring aid: explainQuery (Prüf-Suchen, Übergabe 2026-11-26)", () => {
  /** Scores a text 0.9 when it holds `prefer`, else 0.1; counts calls. */
  function preferring(prefer: string) {
    const r = {
      location: "local" as const,
      calls: 0,
      async rerank(_q: string, docs: string[]): Promise<number[]> {
        r.calls++;
        return docs.map((d) => (d.includes(prefer) ? 0.9 : 0.1));
      },
    };
    return r;
  }

  // Vectors placed by hand: the request points along the first axis.
  // alpha the same way (cosine 1), beta at 45° (cosine √½), gamma at 90°
  // (cosine 0). Only beta's title holds the request word, so the text arm
  // finds beta alone and the arms disagree about the best.
  const placed = () =>
    // Beta's text holds the request word too; its own marker comes first,
    // so it gets its own vector (PlacedEmbedder takes the first match).
    new PlacedEmbedder(4, {
      qqzbeta: at(4, { 0: 1, 1: 1 }),
      qqzalpha: at(4, { 0: 1 }),
      qqzgamma: at(4, { 2: 1 }),
      qqzrequest: at(4, { 0: 1 }),
    });
  const corpus = [
    entry({ section_id: "sec-a", title: "qqzalpha" }),
    entry({ section_id: "sec-b", title: "qqzbeta qqzrequest" }),
    entry({ section_id: "sec-c", title: "qqzgamma" }),
  ];

  it("the same answer as query, and beside it the numbers behind the order", async () => {
    const reranker = preferring("qqzgamma");
    index = await pgIndex({
      embedder: placed(),
      rerank: { reranker, ftsTop: 3, vecTop: 5, when: "always", maxChars: 4000 },
    });
    await index.rebuild(corpus);
    const plain = await index.query("qqzrequest", { bundles: UNBUNDLED, limit: 3 });
    const { result, explain } = await index.explainQuery("qqzrequest", {
      bundles: UNBUNDLED,
      limit: 3,
    });
    // The aid changes nothing about the answer (one side of the rule) …
    expect(result).toEqual(plain);
    // … and reports what made it (the other side).
    expect(explain.candidates.map((c) => c.section_id)).toEqual(
      result.hits.map((h) => h.section_id),
    );
    const by = new Map(explain.candidates.map((c) => [c.section_id, c]));
    expect(by.get("sec-b")?.ftsRank).toBe(1);
    expect(by.get("sec-a")?.ftsRank).toBeUndefined();
    // halfvec keeps about three digits.
    expect(by.get("sec-a")?.cosine).toBeCloseTo(1, 2);
    expect(by.get("sec-b")?.cosine).toBeCloseTo(Math.SQRT1_2, 2);
    expect(by.get("sec-c")?.cosine).toBeCloseTo(0, 2);
    expect(by.get("sec-a")?.vecRank).toBe(1);
    // The reranker's raw score, and the order it made: gamma first.
    expect(by.get("sec-c")?.rerank).toBeCloseTo(0.9, 6);
    expect(by.get("sec-a")?.rerank).toBeCloseTo(0.1, 6);
    expect(result.hits[0]?.section_id).toBe("sec-c");
    expect(explain.rerank).toEqual({ wanted: true, wantedBySetting: true, read: true, head: 3 });
    // The fused value is the hit's score (no tier here).
    for (const h of result.hits) expect(by.get(h.section_id)?.weighted).toBeCloseTo(h.score, 3);
    expect(explain.ftsCount).toBe(1);
    expect(explain.vecCount).toBe(3);
    // The request's mean cosine over every section: (1 + √½ + 0) / 3.
    expect(explain.meanCosine).toBeCloseTo((1 + Math.SQRT1_2) / 3, 2);
    for (const v of Object.values(explain.ms)) expect(v).toBeGreaterThanOrEqual(0);
    expect(explain.ms.total).toBeGreaterThanOrEqual(explain.ms.embed);
  });

  it("meaningArms: each arm in its own order, with the cosine, and the editor's filter before both", async () => {
    // For the editor's mixed list (entwurf suche-nach-bedeutung-im-editor
    // §8.3c): the server needs the ranks of both arms apart, not fused.
    index = await pgIndex({ embedder: placed() });
    await index.rebuild(corpus);
    const arms = await index.meaningArms("qqzrequest", { bundles: UNBUNDLED });
    expect(arms.fts.map((k) => k.section_id)).toEqual(["sec-b"]);
    expect(arms.vec.map((k) => k.section_id)).toEqual(["sec-a", "sec-b", "sec-c"]);
    expect(arms.vec[0]!.cosine).toBeCloseTo(1, 2);
    expect(arms.vec[1]!.cosine).toBeCloseTo(Math.SQRT1_2, 2);
    expect(arms.vec[1]!.file).toBe("a.md");
    // `only` narrows both arms before ranking; an empty `only` finds nothing.
    const only = await index.meaningArms("qqzrequest", {
      bundles: UNBUNDLED,
      only: [{ file: "a.md", section_id: "sec-a" }],
    });
    expect(only).toEqual({ fts: [], vec: [{ file: "a.md", section_id: "sec-a", cosine: expect.closeTo(1, 2) }] });
    expect(await index.meaningArms("qqzrequest", { bundles: UNBUNDLED, only: [] })).toEqual({ fts: [], vec: [] });
  });

  it("rerankWhen reads the head for this search only, and says what the setting would have done", async () => {
    const reranker = preferring("qqzgamma");
    index = await pgIndex({
      embedder: placed(),
      // ftsTop 1, vecTop 2: F = beta, V = alpha, beta. Beta is in V, so
      // `different-hits` does not read.
      rerank: { reranker, ftsTop: 1, vecTop: 2, when: "different-hits", maxChars: 4000 },
    });
    await index.rebuild(corpus);
    const before = await index.explainQuery("qqzrequest", { bundles: UNBUNDLED });
    expect(reranker.calls).toBe(0);
    expect(before.explain.rerank).toEqual({ wanted: false, wantedBySetting: false, read: false, head: 0 });
    expect(before.explain.candidates.some((c) => c.rerank !== undefined)).toBe(false);

    const forced = await index.explainQuery(
      "qqzrequest",
      { bundles: UNBUNDLED },
      { rerankWhen: "always" },
    );
    expect(reranker.calls).toBe(1);
    expect(forced.explain.rerank).toEqual({ wanted: true, wantedBySetting: false, read: true, head: 2 });
    // The override does not stay: the next plain search keeps the setting.
    await index.query("qqzrequest", { bundles: UNBUNDLED });
    expect(reranker.calls).toBe(1);
  });

  it("without a reranker, or with rerank: false, there is no reranker part and no score", async () => {
    index = await pgIndex({ embedder: placed() });
    await index.rebuild(corpus);
    const none = await index.explainQuery("qqzrequest", { bundles: UNBUNDLED });
    expect(none.explain.rerank).toBeUndefined();
    expect(none.explain.candidates).toHaveLength(3);
    expect(none.explain.candidates.every((c) => c.rerank === undefined)).toBe(true);

    const reranker = preferring("qqzgamma");
    const withR = await pgIndex({
      embedder: placed(),
      rerank: { reranker, ftsTop: 3, vecTop: 5, when: "always", maxChars: 4000 },
    });
    await withR.rebuild(corpus);
    const off = await withR.explainQuery(
      "qqzrequest",
      { bundles: UNBUNDLED, rerank: false },
      { rerankWhen: "always" },
    );
    expect(reranker.calls).toBe(0);
    expect(off.explain.rerank).toBeUndefined();
  });

  it("rerankHead tells the observer and returns the same order as without it", async () => {
    const r: RerankerPort = {
      location: "local",
      rerank: async (_q, docs) => docs.map((_d, i) => i),
    };
    const s = { reranker: r, ftsTop: 1, vecTop: 1, when: "always" as const, maxChars: 10 };
    const arms = { keyOf: (x: string) => x, fts: ["a"], vec: ["b"] };
    const seen: unknown[] = [];
    const watched = await rerankHead("q", ["a", "b", "c"], (x) => x, () => 1, s, arms, (o) => seen.push(o));
    const plain = await rerankHead("q", ["a", "b", "c"], (x) => x, () => 1, s, arms);
    expect(watched).toEqual(plain);
    expect(seen).toEqual([{ fts: ["a"], vec: ["b"], wanted: true, head: ["a", "b"], scores: [0, 1] }]);
  });
});
