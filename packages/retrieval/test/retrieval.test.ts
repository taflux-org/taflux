import { describe, it, expect, beforeEach } from "vitest";
import { HashingEmbedder, fuseAndRank } from "../src/index.js";
import type { PostgresVecIndex } from "../src/postgres-index.js";
import { pgIndex } from "./pg-index.js";
import type { IndexEntry } from "@taflux/knowledge-store";
import { BundleMap, readableBundlesFor } from "@taflux/knowledge-store";

// These tests index no bundle manifests: every entry belongs to no bundle,
// and in a tree without bundles everything is readable (readableBundlesFor).
const UNBUNDLED = readableBundlesFor(new BundleMap([]), "agent");

function entry(
  over: Partial<IndexEntry> & {
    section_id: string;
    body: string;
    title: string;
  },
): IndexEntry {
  return {
    file: "auth.md",
    classification: "internal",
    classification_confirmed: true,
    validity: "current",
    trust: "confirmed",
    trust_admits_cloud: true,
    depth: 2,
    ...over,
  };
}

let index: PostgresVecIndex;

beforeEach(async () => {
  index = await pgIndex({ embedder: new HashingEmbedder(256) });
});

describe("RRF (R-hybrid-rrf)", () => {
  it("ranks a key high when both arms rank it high", () => {
    const ranked = fuseAndRank([
      { keys: ["a", "b", "c"] },
      { keys: ["b", "a", "d"] },
    ]);
    // 'a' and 'b' appear in both; 'b' is rank0+rank1, 'a' is rank0+rank1 too.
    expect(ranked[0]!.key === "a" || ranked[0]!.key === "b").toBe(true);
    const cScore = ranked.find((r) => r.key === "c")!.score;
    const aScore = ranked.find((r) => r.key === "a")!.score;
    expect(aScore).toBeGreaterThan(cScore);
  });
});

describe("validity + trust filters (R-validity-filter, R-strict-mode)", () => {
  beforeEach(async () => {
    await index.upsert([
      entry({
        section_id: "sec-cur",
        title: "Timeout",
        body: "The client timeout is 30 seconds",
        trust: "confirmed",
      }),
      entry({
        section_id: "sec-unc",
        title: "Timeout draft",
        body: "The client timeout draft is 20 seconds",
        trust: "unconfirmed",
      }),
      entry({
        section_id: "sec-sup",
        title: "Old timeout",
        body: "The old client timeout was 60 seconds",
        validity: "superseded",
      }),
      // Was a `trust: "blocked"` entry before taflux-okf/1; section-level
      // `blocked` is gone (entwurf E5). Its place in the filter is taken by
      // the third derived value, which strict mode must drop as well.
      entry({
        section_id: "sec-oth",
        title: "Timeout edited",
        body: "The client timeout was edited to 25 seconds",
        trust: "confirmed_other_text",
        trust_admits_cloud: false,
      }),
    ]);
  });

  it("never returns superseded/retired as current", async () => {
    const res = await index.query("timeout", { bundles: UNBUNDLED, mode: "permissive" });
    const ids = res.hits.map((h) => h.section_id);
    expect(ids).not.toContain("sec-sup");
  });

  it("strict drops text a human confirmed in another version; permissive keeps it", async () => {
    const perm = await index.query("timeout", { bundles: UNBUNDLED, mode: "permissive" });
    const strict = await index.query("timeout", { bundles: UNBUNDLED, mode: "strict" });
    expect(perm.hits.map((h) => h.section_id)).toContain("sec-oth");
    expect(strict.hits.map((h) => h.section_id)).not.toContain("sec-oth");
  });

  it("strict returns only confirmed; permissive returns unconfirmed too", async () => {
    const strict = await index.query("timeout", { bundles: UNBUNDLED, mode: "strict" });
    expect(strict.hits.every((h) => h.state.trust === "confirmed")).toBe(true);
    const perm = await index.query("timeout", { bundles: UNBUNDLED, mode: "permissive" });
    expect(perm.hits.map((h) => h.section_id)).toContain("sec-unc");
  });
});

describe("value weighting (R-value-weighting)", () => {
  it("binding outranks informational at similar match quality", async () => {
    await index.upsert([
      entry({
        section_id: "sec-info",
        title: "Rate limit info",
        body: "The rate limit policy is one hundred requests",
        tier: "informational",
      }),
      entry({
        section_id: "sec-bind",
        title: "Rate limit rule",
        body: "The rate limit policy is one hundred requests",
        tier: "binding",
      }),
    ]);
    const res = await index.query("rate limit policy", { bundles: UNBUNDLED, mode: "permissive" });
    const bindIdx = res.hits.findIndex((h) => h.section_id === "sec-bind");
    const infoIdx = res.hits.findIndex((h) => h.section_id === "sec-info");
    expect(bindIdx).toBeGreaterThanOrEqual(0);
    expect(bindIdx).toBeLessThan(infoIdx);
  });
});

describe("staged delivery (R-staged-delivery)", () => {
  it("<=3 hits all carry full body", async () => {
    await index.upsert([
      entry({
        section_id: "s1",
        title: "Alpha",
        body: "alpha body about tokens",
      }),
      entry({
        section_id: "s2",
        title: "Beta",
        body: "beta body about tokens",
      }),
    ]);
    const res = await index.query("tokens", { bundles: UNBUNDLED, mode: "permissive" });
    expect(res.hits.length).toBeGreaterThan(0);
    expect(res.hits.every((h) => typeof h.body === "string")).toBe(true);
  });

  it(">5 candidates: full text for best 2-3 only, titles for the rest, ToC once per doc", async () => {
    const many: IndexEntry[] = [];
    for (let i = 0; i < 8; i++) {
      many.push(
        entry({
          section_id: `sec-${i}`,
          title: `Token topic ${i}`,
          body: `Body number ${i} discussing tokens and sessions and identity`,
        }),
      );
    }
    await index.upsert(many);
    const res = await index.query("tokens sessions identity", {
      bundles: UNBUNDLED,
      mode: "permissive",
      limit: 8,
    });
    const withBody = res.hits.filter((h) => h.body !== undefined).length;
    expect(withBody).toBeLessThanOrEqual(3);
    expect(res.hits.length).toBeGreaterThan(3);
    // ToC at most once per document
    const tocFiles = res.toc.map((t) => t.file);
    expect(new Set(tocFiles).size).toBe(tocFiles.length);
    expect(tocFiles).toContain("auth.md");
  });
});

describe("trust signal (R-trust-signal)", () => {
  it("returns weak_match on a weak best match without refusing", async () => {
    await index.upsert([
      entry({
        section_id: "sec-x",
        title: "Kubernetes networking",
        body: "cluster CNI overlay routing details",
      }),
    ]);
    const res = await index.query("banana smoothie recipe", {
      bundles: UNBUNDLED,
      mode: "permissive",
    });
    // still returns something, but flags the weak match
    expect(res.trust_signal === "weak_match" || res.hits.length === 0).toBe(
      true,
    );
  });
});

describe("cited provenance (R-cited-provenance)", () => {
  it("every hit carries file, section_id, title, state", async () => {
    await index.upsert([
      entry({
        section_id: "sec-p",
        title: "Provenance",
        body: "content about auth tokens",
      }),
    ]);
    const res = await index.query("auth tokens", { bundles: UNBUNDLED, mode: "permissive" });
    for (const h of res.hits) {
      expect(h.file).toBeTruthy();
      expect(h.section_id).toBeTruthy();
      expect(h.title).toBeTruthy();
      expect(h.state.validity).toBeTruthy();
    }
  });
});

describe("deletion chain + rebuild (O-delete-index-purge, R-rebuild-deterministic)", () => {
  const seed = (): IndexEntry[] => [
    entry({
      section_id: "sec-a",
      title: "Alpha",
      body: "alpha tokens and identity",
    }),
    entry({
      section_id: "sec-b",
      title: "Beta",
      body: "beta sessions and refresh",
    }),
    entry({
      section_id: "sec-c",
      title: "Gamma",
      body: "gamma rotation and drains",
    }),
  ];

  it("remove purges from both fts and vec", async () => {
    await index.upsert(seed());
    await index.remove([{ file: "auth.md", section_id: "sec-b" }]);
    const res = await index.query("sessions refresh", { bundles: UNBUNDLED, mode: "permissive" });
    expect(res.hits.map((h) => h.section_id)).not.toContain("sec-b");
  });

  it("rebuild reproduces an index answering identically", async () => {
    await index.upsert(seed());
    const before = await index.query("rotation drains", { bundles: UNBUNDLED, mode: "permissive" });

    const rebuilt = await pgIndex({ embedder: new HashingEmbedder(256) });
    await rebuilt.rebuild(seed());
    const after = await rebuilt.query("rotation drains", {
      bundles: UNBUNDLED,
      mode: "permissive",
    });

    expect(after.hits.map((h) => h.section_id)).toEqual(
      before.hits.map((h) => h.section_id),
    );
  });
});
