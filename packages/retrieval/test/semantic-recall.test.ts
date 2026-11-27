import { describe, it, expect } from "vitest";

import { fuseAndRank, RRF_K } from "../src/index.js";
import type { PostgresVecIndex } from "../src/postgres-index.js";
import { pgIndex } from "./pg-index.js";
import type { EmbedderPort, IndexEntry } from "@taflux/knowledge-store";
import { BundleMap, readableBundlesFor } from "@taflux/knowledge-store";

// These tests index no bundle manifests: every entry belongs to no bundle,
// and in a tree without bundles everything is readable (readableBundlesFor).
const UNBUNDLED = readableBundlesFor(new BundleMap([]), "agent");

/**
 * Two invariants that depend on constants:
 *
 * 1. **Local search returns semantic-only neighbours** (no shared word). A
 *    relevance cut on `query` would silently remove that.
 * 2. **The `classify` cut means "found by both arms"**, which follows from the
 *    relation between RRF_K and weakMatchThreshold.
 *
 * The vectors are stubbed, since the tests concern retrieval logic, not
 * embedding quality.
 */

/** An embedder with hand-placed vectors, so "near" and "far" are exact. */
class StubEmbedder implements EmbedderPort {
  readonly dimension = 4;
  constructor(private readonly vectors: Record<string, number[]>) {}
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => {
      for (const [key, v] of Object.entries(this.vectors)) {
        if (t.includes(key)) return v;
      }
      return [0, 0, 0, 1]; // orthogonal to everything named below
    });
  }
}

const SECRET_TITLE = "Sondervereinbarung";
const SECRET_BODY = "Für diese Person gilt eine Frist von zwölf Monaten.";
/** Shares no word with the secret section — only its meaning is close. */
const QUERY = "Aufhebungsvertrag Abfindung Freistellung";

function entry(over: Partial<IndexEntry> & { section_id: string }): IndexEntry {
  return {
    file: "notes/personal.md",
    title: "T",
    body: "B",
    classification: "internal",
    classification_confirmed: true,
    validity: "current",
    trust: "confirmed",
    trust_admits_cloud: true,
    depth: 2,
    ...over,
  };
}

/** The secret section and the query sit on the same axis; the decoy does not. */
function makeIndex(): Promise<PostgresVecIndex> {
  return pgIndex({
    embedder: new StubEmbedder({
      [SECRET_TITLE]: [1, 0, 0, 0],
      [QUERY]: [1, 0, 0, 0],
      Ferienanspruch: [0, 1, 0, 0],
    }),
  });
}

let index: PostgresVecIndex;

async function seed(): Promise<void> {
  await index.rebuild([
    entry({
      section_id: "sec-secret",
      title: SECRET_TITLE,
      body: SECRET_BODY,
      classification: "secret",
    }),
    entry({
      section_id: "sec-other",
      title: "Ferienanspruch",
      body: "Zwanzig Tage im Jahr.",
    }),
  ]);
}

describe("local search returns semantic-only neighbours", () => {
  it("finds a section that shares no word with the query", async () => {
    index = await makeIndex();
    await seed();

    // The keyword arm cannot possibly match: not one token overlaps.
    const wordsInQuery = new Set(QUERY.toLowerCase().split(/\W+/));
    for (const w of `${SECRET_TITLE} ${SECRET_BODY}`
      .toLowerCase()
      .split(/\W+/)) {
      if (w.length > 1) expect(wordsInQuery.has(w)).toBe(false);
    }

    const result = await index.query(QUERY, { bundles: UNBUNDLED, limit: 10 });
    // Somebody researching in the closed space must get this hit. It is the
    // whole reason retrieval is hybrid rather than keyword-only.
    expect(result.hits.map((h) => h.section_id)).toContain("sec-secret");
  });

  it("flags the weak match but never drops it", async () => {
    index = await makeIndex();
    await seed();
    const result = await index.query(QUERY, { bundles: UNBUNDLED, limit: 10 });
    // A one-armed hit is below the weak-match line, so it is marked…
    expect(result.trust_signal).toBe("weak_match");
    // …and still delivered. Marking and withholding are different acts, and
    // this system only ever does the first.
    expect(result.hits.length).toBeGreaterThan(0);
    expect(result.hits.map((h) => h.section_id)).toContain("sec-secret");
  });

  it("the threshold is a signal in query(), never a filter", async () => {
    // Raising the threshold absurdly high must change the signal and nothing
    // about which sections come back.
    const strict = await pgIndex({
      embedder: new StubEmbedder({
        [SECRET_TITLE]: [1, 0, 0, 0],
        [QUERY]: [1, 0, 0, 0],
      }),
      weakMatchThreshold: 999,
    });
    try {
      await strict.rebuild([
        entry({
          section_id: "sec-secret",
          title: SECRET_TITLE,
          body: SECRET_BODY,
        }),
      ]);
      const result = await strict.query(QUERY, { bundles: UNBUNDLED, limit: 10 });
      expect(result.trust_signal).toBe("weak_match");
      expect(result.hits.map((h) => h.section_id)).toEqual(["sec-secret"]);
    } finally {
      await strict.close();
    }
  });
});

describe("the classify cut, and the constants it rests on", () => {
  it("means 'both arms found it' at the current RRF_K and threshold", async () => {
    // With RRF_K = 60, the default threshold of 0.02 lies between a one-armed
    // and a two-armed best hit. Lower, and classify answers `secret` to
    // everything; higher, and it misses real two-armed hits.
    const defaultThreshold = 0.02;
    const oneArm = fuseAndRank([{ keys: ["a"] }, { keys: [] }])[0]!.score;
    const twoArms = fuseAndRank([{ keys: ["a"] }, { keys: ["a"] }])[0]!.score;

    // rank is 0-based, so the best hit in one arm scores 1/RRF_K exactly.
    expect(oneArm).toBeCloseTo(1 / RRF_K, 10);
    expect(twoArms).toBeCloseTo(2 / RRF_K, 10);
    expect(oneArm).toBeLessThan(defaultThreshold);
    expect(twoArms).toBeGreaterThan(defaultThreshold);

    // And the index's own default is that number, not a coincidence in a test.
    const probe = await pgIndex({ embedder: new StubEmbedder({}) });
    try {
      expect(
        (probe as unknown as { weakMatchThreshold: number }).weakMatchThreshold,
      ).toBe(defaultThreshold);
    } finally {
      await probe.close();
    }
  });

  it("does not see a semantic-only neighbour — the documented level-1 gap", async () => {
    index = await makeIndex();
    await seed();

    // To classify, this semantic-only query touches nothing.
    const r = await index.classify({ text: QUERY });
    expect(r.classification).toBe("public");
    expect(r.fail_closed).toBe(false);

    // Accepted, because level 2 protects: the cloud index lacks the secret
    // section, so answers are incomplete, never leaked (reported by point 4).
    // Without the cut, every request would touch every section.
    const sharesAWord = await index.classify({ text: `${SECRET_TITLE} Frist` });
    expect(sharesAWord.classification).toBe("secret");
  });

  it("still catches the semantic-only case when ids are named", async () => {
    // The id arm has no relevance question to answer, so it is exact. A caller
    // that already holds references gets the strict answer.
    index = await makeIndex();
    await seed();
    expect(
      (await index.classify({ section_ids: ["sec-secret"] })).classification,
    ).toBe("secret");
  });
});

describe("the omission checker counts, and counts only", () => {
  /**
   * The omission checker (point 4) shares `classify`'s cut via `touchedRows`;
   * without it, every request would report withheld sections.
   */
  const cloudAdmits = (s: {
    classification?: string;
    classification_confirmed?: boolean;
  }): boolean =>
    s.classification !== "secret" && s.classification_confirmed === true;

  it("counts a withheld section the request actually touches", async () => {
    index = await makeIndex();
    await seed();
    // Shares a word and sits on the query's axis: both arms, over the cut.
    const r = await index.countWithheld(
      { text: `${SECRET_TITLE} Frist` },
      cloudAdmits,
    );
    expect(r).toEqual({ withheld: 1, checked: true });
  });

  it("counts nothing for a semantic-only near miss", async () => {
    index = await makeIndex();
    await seed();
    // The accepted gap: one arm only, so not counted; still no leak.
    const r = await index.countWithheld({ text: QUERY }, cloudAdmits);
    expect(r).toEqual({ withheld: 0, checked: true });
  });

  it("counts nothing for a request that touches nothing at all", async () => {
    index = await makeIndex();
    await seed();
    const r = await index.countWithheld(
      { text: "wann ist das standup" },
      cloudAdmits,
    );
    expect(r).toEqual({ withheld: 0, checked: true });
  });

  it("counts an unconfirmed classification as withheld too", async () => {
    // The predicate refuses unconfirmed levels, as in an unmigrated bundle.
    index = await makeIndex();
    await index.rebuild([
      entry({
        section_id: "sec-secret",
        title: SECRET_TITLE,
        body: SECRET_BODY,
        classification: "internal",
        classification_confirmed: false,
      }),
    ]);
    const r = await index.countWithheld(
      { text: `${SECRET_TITLE} Frist` },
      cloudAdmits,
    );
    expect(r).toEqual({ withheld: 1, checked: true });
  });

  it("reports unchecked rather than zero when it cannot run", async () => {
    // The one answer that actively misleads is "0" from a check that never
    // happened: zero asserts completeness, and nothing was established.
    index = await makeIndex();
    await seed();
    expect(await index.countWithheld({ text: "" }, cloudAdmits)).toEqual({
      withheld: 0,
      checked: false,
    });
    expect(await index.countWithheld({}, cloudAdmits)).toEqual({
      withheld: 0,
      checked: false,
    });
  });

  it("moves with the cut, because it is the cut", async () => {
    // A threshold above the two-arm score silences the checker too.
    const twoArms = 2 / (RRF_K + 0);
    const deaf = await pgIndex({
      embedder: new StubEmbedder({
        [SECRET_TITLE]: [1, 0, 0, 0],
        [QUERY]: [1, 0, 0, 0],
      }),
      weakMatchThreshold: twoArms + 0.001,
    });
    try {
      await deaf.rebuild([
        entry({
          section_id: "sec-secret",
          title: SECRET_TITLE,
          body: SECRET_BODY,
          classification: "secret",
        }),
      ]);
      expect(
        await deaf.countWithheld(
          { text: `${SECRET_TITLE} Frist` },
          cloudAdmits,
        ),
      ).toEqual({ withheld: 0, checked: true });
    } finally {
      await deaf.close();
    }
  });

  it("returns a count and nothing else — no ids, no scores", async () => {
    // No ranks or scores: a similarity signal could be climbed to approximate
    // the protected text.
    index = await makeIndex();
    await seed();
    const r = await index.countWithheld(
      { text: `${SECRET_TITLE} Frist` },
      cloudAdmits,
    );
    expect(Object.keys(r).sort()).toEqual(["checked", "withheld"]);
    expect(JSON.stringify(r)).not.toContain("sec-");
    expect(JSON.stringify(r)).not.toContain(SECRET_TITLE);
  });
});
