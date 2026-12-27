import type { IndexEntry, IndexPort } from "@taflux/knowledge-store";
import { BundleMap, RoleRegistry, readableBundlesFor } from "@taflux/knowledge-store";
import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { HashingEmbedder, PostgresVecIndex } from "../src/index.js";
import { testPgUrl } from "../src/testing.js";

// These tests index no bundle manifests: every entry belongs to no bundle,
// and in a tree without bundles everything is readable (readableBundlesFor).
const UNBUNDLED = readableBundlesFor(new BundleMap([]), "agent");

/**
 * The IndexPort contract, run against every backend. The SQLite file is the
 * reference implementation; the Postgres implementation must
 * answer the contract's questions the same way — what is found, what is
 * filtered, what a count says.
 *
 * The ranking itself may differ between implementations (Postgres ranks
 * text with BM25 from pg_search); the contract below asserts no exact order
 * between unrelated hits.
 * It runs once with the full vector and once with the shortened (MRL)
 * layout, so the two-pass search keeps the contract too.
 *
 * The Postgres half needs `TAFLUX_TEST_PG_URL` (TEST.md). It fails without it
 * (Entscheid 17) instead of being skipped: a skipped half would be a green
 * run that proved nothing about the deployment's index.
 */

const PG_URL = testPgUrl();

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

const CORPUS: IndexEntry[] = [
  entry({
    section_id: "sec-trains",
    title: "Rail travel",
    body: "Employees take the train for trips under six hours.",
    tier: "binding",
  }),
  entry({
    section_id: "sec-flights",
    title: "Air travel",
    body: "Flights need a written exception from the travel office.",
    trust: "unconfirmed",
    classification_confirmed: false,
    trust_admits_cloud: false,
  }),
  entry({
    section_id: "sec-old-rule",
    title: "Old travel rule",
    body: "The train rule of 2019, superseded by the current one.",
    validity: "superseded",
    classification: "secret",
  }),
  entry({
    file: "b.md",
    section_id: "sec-costs",
    title: "Cost reporting",
    body: "Travel costs are reported monthly with receipts.",
  }),
];

function contract(name: string, make: () => IndexPort | Promise<IndexPort>) {
  describe(`${name}: the IndexPort contract`, () => {
    let index: IndexPort & { close?: () => void | Promise<void> };

    beforeEach(async () => {
      index = await make();
      await index.rebuild(CORPUS);
    });

    afterAll(async () => {
      await index.close?.();
    });

    it("finds by keyword, filters superseded, and stages the delivery", async () => {
      const res = await index.query("train travel", { bundles: UNBUNDLED });
      const ids = res.hits.map((h) => h.section_id);
      expect(ids).toContain("sec-trains");
      // Superseded sections never leave the query path.
      expect(ids).not.toContain("sec-old-rule");
      // Staged delivery: the best hits carry their bodies.
      expect(res.hits[0]!.body).toBeTruthy();
      // Each source file's table of contents appears once, in document order.
      const tocA = res.toc.find((t) => t.file === "a.md");
      expect(tocA?.sections.map((s) => s.section_id)).toEqual(["sec-trains", "sec-flights", "sec-old-rule"]);
    });

    // Reader groups (Meilenstein 5). Two bundles: "open" readable by everyone,
    // "curated" only by the group `curators` (= the editor's `human`).
    describe("only readable bundles are searched", () => {
      const map = new BundleMap(
        [
          {
            path: "bundles/open",
            bundle_id: "bnd_open",
            readers: ["everyone"],
          },
          {
            path: "bundles/curated",
            bundle_id: "bnd_curated",
            readers: ["curators"],
          },
        ],
        new RoleRegistry({ curators: ["human"] }),
      );
      const inBundle = (bundle: "open" | "curated", n: number, body: string): IndexEntry =>
        entry({
          file: `bundles/${bundle}/n${n}.md`,
          section_id: `sec-${bundle}-${n}`,
          title: `${bundle} ${n}`,
          body,
          bundle: `bundles/${bundle}`,
          bundle_id: `bnd_${bundle}`,
          readers: bundle === "open" ? ["everyone"] : ["curators"],
        });
      // The curated sections match the request word for word, the open ones
      // only partly: unfiltered, the curated ones would take every place.
      const BUNDLED: IndexEntry[] = [
        ...[1, 2, 3, 4, 5, 6].map((n) => inBundle("curated", n, "zebra crossing rules zebra crossing")),
        ...[1, 2, 3].map((n) => inBundle("open", n, "zebra notes")),
      ];

      it("an agent finds nothing from the curated bundle, and still gets a full list", async () => {
        await index.rebuild(BUNDLED);
        const agent = readableBundlesFor(map, "agent");
        expect(agent.ids).toEqual(["bnd_open"]);
        const res = await index.query("zebra crossing rules", {
          bundles: agent,
          limit: 3,
        });
        const ids = res.hits.map((h) => h.section_id);
        // The safe half: nothing from the bundle the agent may not read.
        expect(ids.filter((id) => id.startsWith("sec-curated"))).toEqual([]);
        // The useful half: the filter runs before ranking, so the three
        // places go to the three readable sections, not to nobody.
        expect([...ids].sort()).toEqual(["sec-open-1", "sec-open-2", "sec-open-3"]);
        // The table of contents names no file of the curated bundle either.
        expect(res.toc.filter((t) => t.file.startsWith("bundles/curated"))).toEqual([]);
      });

      it("the editor's human, a curator, finds both bundles", async () => {
        await index.rebuild(BUNDLED);
        const human = readableBundlesFor(map, "human");
        expect(human.ids).toEqual(["bnd_curated", "bnd_open"]);
        const res = await index.query("zebra crossing rules", {
          bundles: human,
          limit: 10,
        });
        const ids = res.hits.map((h) => h.section_id);
        expect(ids).toContain("sec-curated-1");
        expect(ids).toContain("sec-open-1");
      });

      it("an empty list finds nothing, and says the match is weak", async () => {
        await index.rebuild(BUNDLED);
        const nobody = readableBundlesFor(
          new BundleMap(
            [
              {
                path: "bundles/curated",
                bundle_id: "bnd_curated",
                readers: ["curators"],
              },
            ],
            new RoleRegistry({ curators: ["human"] }),
          ),
          "agent",
        );
        expect(nobody.ids).toEqual([]);
        const res = await index.query("zebra", { bundles: nobody });
        expect(res.hits).toEqual([]);
        expect(res.toc).toEqual([]);
        expect(res.trust_signal).toBe("weak_match");
      });

      // The number says nothing about the curated bundle, and the places of
      // the count go to readable sections: with a limit of 3, the six better
      // curated matches would otherwise push the open ones out.
      it("countWithheld counts only in the readable bundles", async () => {
        if (!index.countWithheld) return;
        await index.rebuild(BUNDLED);
        const count = (who: "agent" | "human", limit: number) =>
          index.countWithheld!({ text: "zebra crossing rules", limit }, () => false, readableBundlesFor(map, who));
        // Room for all nine: only the three open ones count.
        expect(await count("agent", 20)).toEqual({ withheld: 3, checked: true });
        expect(await count("agent", 3)).toEqual({ withheld: 3, checked: true });
        expect(await count("human", 20)).toEqual({ withheld: 9, checked: true });
      });

      it("sections outside every bundle are not found once the tree has bundles", async () => {
        await index.rebuild([...BUNDLED, entry({ file: "loose.md", section_id: "sec-loose", body: "zebra" })]);
        const res = await index.query("zebra", {
          bundles: readableBundlesFor(map, "human"),
          limit: 20,
        });
        expect(res.hits.map((h) => h.section_id)).not.toContain("sec-loose");
      });
    });

    it("strict mode serves only sections a human confirmed", async () => {
      const strict = await index.query("travel exception flights", {
        bundles: UNBUNDLED,
        mode: "strict",
      });
      expect(strict.hits.map((h) => h.section_id)).not.toContain("sec-flights");
      const permissive = await index.query("travel exception flights", { bundles: UNBUNDLED });
      expect(permissive.hits.map((h) => h.section_id)).toContain("sec-flights");
    });

    it("remove takes a section out; rebuild starts over", async () => {
      await index.remove([{ file: "b.md", section_id: "sec-costs" }]);
      const res = await index.query("cost reporting receipts", { bundles: UNBUNDLED });
      expect(res.hits.map((h) => h.section_id)).not.toContain("sec-costs");

      await index.rebuild(CORPUS.slice(0, 1));
      const after = await index.query("train", { bundles: UNBUNDLED });
      expect(after.hits.map((h) => h.section_id)).toEqual(["sec-trains"]);
    });

    it("edges are scoped to their source file, and dangling ends say so", async () => {
      if (!index.upsertEdges || !index.backlinks || !index.outlinks) return;
      await index.upsertEdges(
        ["a.md"],
        [
          {
            src_file: "a.md",
            src_id: "sec-flights",
            rel: "exception_to",
            dst_file: "a.md",
            dst_id: "sec-trains",
            origin: "stored",
            state: "confirmed",
            note: "long trips",
          },
          {
            src_file: "a.md",
            src_id: "sec-trains",
            rel: "see_also",
            dst_file: "gone.md",
            dst_id: "sec-nowhere",
            origin: "stored",
          },
        ],
      );
      const back = await index.backlinks("a.md", "sec-trains");
      expect(back).toHaveLength(1);
      expect(back[0]).toMatchObject({
        section_id: "sec-flights",
        rel: "exception_to",
        note: "long trips",
        dangling: false,
        title: "Air travel",
      });
      const out = await index.outlinks("a.md", "sec-trains");
      expect(out[0]).toMatchObject({
        section_id: "sec-nowhere",
        dangling: true,
      });
      // Re-indexing another file must not drop a.md's edges.
      await index.upsertEdges(["b.md"], []);
      expect(await index.backlinks("a.md", "sec-trains")).toHaveLength(1);
      // Re-indexing a.md with no edges drops them.
      await index.upsertEdges(["a.md"], []);
      expect(await index.backlinks("a.md", "sec-trains")).toHaveLength(0);
    });

    it("lookupSection says where an id lives now", async () => {
      if (!index.lookupSection) return;
      const loc = await index.lookupSection("sec-costs");
      expect(loc).toMatchObject({ file: "b.md", title: "Cost reporting" });
      expect(await index.lookupSection("sec-missing")).toBeUndefined();
    });

    it("classify: ids fold to the highest level; an unknown id falls closed", async () => {
      if (!index.classify) return;
      // A superseded secret still makes the topic secret (no validity filter).
      const both = await index.classify({
        section_ids: ["sec-trains", "sec-old-rule"],
      });
      expect(both).toMatchObject({
        classification: "secret",
        fail_closed: false,
      });
      const unknown = await index.classify({
        section_ids: ["sec-trains", "sec-not-there"],
      });
      expect(unknown.fail_closed).toBe(true);
      const empty = await index.classify({});
      expect(empty.fail_closed).toBe(true);
    });

    it("countWithheld reports a count and nothing else", async () => {
      if (!index.countWithheld) return;
      const text = "train travel trips";
      // Which sections a bag-of-words cut touches depends on the corpus, so
      // the assertion is the invariant, not a fixed number: what the
      // predicate refuses is counted, and all or nothing at its two ends.
      let seen = 0;
      const all = await index.countWithheld(
        { text },
        () => {
          seen += 1;
          return false;
        },
        UNBUNDLED,
      );
      expect(all).toEqual({ withheld: seen, checked: true });
      expect(seen).toBeGreaterThan(0);
      expect(await index.countWithheld({ text }, () => true, UNBUNDLED)).toEqual({ withheld: 0, checked: true });
      const nothing = await index.countWithheld({ text: "" }, () => true, UNBUNDLED);
      expect(nothing).toEqual({ withheld: 0, checked: false });
    });
  });
}

// The contract is the statement of what the one index promises its
// callers (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69,
// Entscheid 4).

describe("postgres (TAFLUX_TEST_PG_URL)", () => {
  contract("postgres", () => new PostgresVecIndex({ embedder: new HashingEmbedder(64), url: PG_URL! }));
  contract(
    "postgres, shortened vectors",
    () =>
      new PostgresVecIndex({
        embedder: new HashingEmbedder(64, { truncatable: true }),
        coarseDimension: 32,
        url: PG_URL!,
      }),
  );

  it("both numbers of a count come back; a database from before gets the second one", async () => {
    const open = () => new PostgresVecIndex({ embedder: new HashingEmbedder(64), url: PG_URL! });
    const before = open();
    await before.rebuild([]);
    await before.close();
    const c = new pg.Client({ connectionString: PG_URL! });
    await c.connect();
    await c.query("ALTER TABLE delivery_omissions DROP COLUMN unconfirmed");
    // The database stays between runs; `writeOmissionCount` writes once.
    await c.query("DELETE FROM delivery_omissions WHERE delivery_id IN ('old', 'new')");
    await c.query(
      "INSERT INTO delivery_omissions (delivery_id, kind, withheld, checked) VALUES ('old', 'confidentiality', 2, true) ON CONFLICT DO NOTHING",
    );
    await c.end();
    const index = open();
    try {
      expect(await index.omissionCount("old", "confidentiality")).toEqual({
        withheld: 2,
        unconfirmed: 0,
        checked: true,
      });
      await index.writeOmissionCount({
        delivery_id: "new",
        kind: "confidentiality",
        withheld: 3,
        unconfirmed: 1,
        checked: true,
      });
      expect(await index.omissionCount("new", "confidentiality")).toEqual({
        withheld: 3,
        unconfirmed: 1,
        checked: true,
      });
    } finally {
      await index.close();
    }
  });

  it("a changed vector layout drops and rebuilds the tables", async () => {
    const first = new PostgresVecIndex({
      embedder: new HashingEmbedder(64, { truncatable: true }),
      url: PG_URL!,
    });
    await first.rebuild(CORPUS);
    await first.close();
    // Same length, another coarse size: the HNSW index expression and the
    // stored meaning differ, so the tables are rebuilt.
    const second = new PostgresVecIndex({
      embedder: new HashingEmbedder(64, { truncatable: true }),
      coarseDimension: 32,
      url: PG_URL!,
    });
    await second.rebuild(CORPUS.slice(0, 2));
    const res = await second.query("train", { bundles: UNBUNDLED });
    expect(res.hits.map((h) => h.section_id)).toContain("sec-trains");
    await second.close();
  });

  it("BM25 keeps umlauts inside a word (pg_search)", async () => {
    const index = new PostgresVecIndex({
      embedder: new HashingEmbedder(64),
      url: PG_URL!,
    });
    await index.rebuild([
      entry({ section_id: "sec-umlaut", title: "Überprüfung", body: "Jährliche Prüfung der Konten." }),
      entry({ section_id: "sec-other", title: "Reisen", body: "Bahn statt Flug." }),
    ]);
    const res = await index.query("Prüfung", { bundles: UNBUNDLED });
    expect(res.hits[0]?.section_id).toBe("sec-umlaut");
    await index.close();
  });

  it("a changed embedder dimension drops and rebuilds the tables", async () => {
    const first = new PostgresVecIndex({
      embedder: new HashingEmbedder(64),
      url: PG_URL!,
    });
    await first.rebuild(CORPUS);
    await first.close();
    // Same database, different dimension: the derived tables are dropped
    // and recreated rather than failing on the first write.
    const second = new PostgresVecIndex({
      embedder: new HashingEmbedder(32),
      url: PG_URL!,
    });
    await second.rebuild(CORPUS.slice(0, 2));
    const res = await second.query("train", { bundles: UNBUNDLED });
    expect(res.hits.map((h) => h.section_id)).toContain("sec-trains");
    await second.close();
  });
});
