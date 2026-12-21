import { describe, expect, it } from "vitest";

import {
  addEdge,
  addTermToVocabularyMarkdown,
  assertCreateInvariants,
  assertNoHeadingInBody,
  canonicalizeTerm,
  deriveStructuralEdges,
  type Edge,
  edgesOfSection,
  extractMentions,
  findHeadingsInBody,
  getSection,
  HeadingInBodyError,
  importedSectionState,
  listSections,
  type NoteState,
  normalizeIds,
  noteStateOf,
  parseDocument,
  parseVocabulary,
  planImport,
  promoteHeadings,
  proposeTerm,
  removeEdge,
  runCommitGate,
  type SectionState,
  serializeDocument,
  settleEdge,
  settleEdgesOnReview,
  trigramSimilarity,
  WriteRuleError,
} from "../src/index.js";
import { noteDoc, sec } from "./helpers.js";

const NOTE = `---
title: Auth
type: guideline
---

## Overview {#sec-a01f22}

The service issues tokens. See [timeouts](auth.md#sec-b1e8d4).

### Timeouts {#sec-b1e8d4}

Ninety seconds.

### Retries {#sec-c02e11}

Three attempts.

## Operations {#sec-d13f00}

Runbook lives elsewhere.
`;

const VOCAB = `---
type: schema
vocabulary:
  types:
    - type: guideline
      default_tier: recommended
      description: A recommended way of working, not binding.
      synonyms: [guidance, richtlinie]
    - type: value
      default_tier: binding
  tags: [security]
  relations:
    - term: see_also
      reverse: see also
      synonyms: [related]
---

# Vocabulary
`;

function doc(): ReturnType<typeof parseDocument> {
  return normalizeIds(parseDocument(NOTE), "auth.md").doc;
}

describe("structural relations are computed from the heading levels", () => {
  it("gives parent, child, prev, next and sibling their document meaning", () => {
    const map = deriveStructuralEdges(doc(), "auth.md");

    const timeouts = map.get("sec-b1e8d4")!;
    const rel = (name: string): string[] => timeouts.filter((r) => r.rel === name).map((r) => r.ref.sectionId);

    expect(rel("parent")).toEqual(["sec-a01f22"]);
    expect(rel("next")).toEqual(["sec-c02e11"]);
    expect(rel("prev")).toEqual([]);
    expect(rel("sibling")).toEqual(["sec-c02e11"]);

    // The h2s are siblings of each other, not of the h3s under them.
    const overview = map.get("sec-a01f22")!;
    expect(overview.filter((r) => r.rel === "child").map((r) => r.ref.sectionId)).toEqual(["sec-b1e8d4", "sec-c02e11"]);
    expect(overview.filter((r) => r.rel === "sibling").map((r) => r.ref.sectionId)).toEqual(["sec-d13f00"]);
    // Structure is mechanical: never a proposal.
    expect(overview.every((r) => r.origin === "structure" && !r.state)).toBe(true);
  });

  it("derives nothing from a document with one section", () => {
    const single = normalizeIds(
      parseDocument("---\ntype: guideline\n---\n\n## Only {#sec-aaaaaa}\n\nText.\n"),
      "x.md",
    ).doc;
    expect(deriveStructuralEdges(single, "x.md").get("sec-aaaaaa")).toEqual([]);
  });

  // Was: "mirrors the level of each heading into the meta file". The level
  // mirror is gone (ADR 0068, point 7: the heading is the only place a level lives); the
  // inverse: structure is never stored, so a header can't contradict it.
  it("is never stored: the header has no structural edge and no level", () => {
    const n = noteDoc({
      body: "## A {#sec-aaaaaa}\n\na\n\n### B {#sec-bbbbbb}\n\nb",
      note: {
        sections: [sec({ id: "sec-aaaaaa" }), sec({ id: "sec-bbbbbb" })],
      },
    });
    const text = parseDocument(serializeDocument(n));
    const lines = noteStateOf(text).sections;
    expect(lines.every((s) => s.edges === undefined)).toBe(true);
    expect(serializeDocument(n)).not.toMatch(/level:|parent|child/);
  });
});

describe("mentions follow the body text", () => {
  it("finds markdown links and bare jump-marks, but not heading attributes", () => {
    const refs = extractMentions(
      "See [x](other.md#sec-112233), [y](taflux://bnd_7f3a91/sec-aabbcc) and #sec-445566 but not {#sec-778899}.",
      "self.md",
    );
    expect(refs.map((r) => `${r.bundleId ?? r.file}#${r.sectionId}`)).toEqual([
      "other.md#sec-112233",
      "bnd_7f3a91#sec-aabbcc",
      "self.md#sec-445566",
    ]);
  });

  // Was: "drops a mention when the link leaves the text" via reconcile. A
  // mention is computed from the body on every read now, so it cannot
  // outlive its link.
  it("drops a mention when the link leaves the text", () => {
    const state = sec({ id: "sec-a01f22" });
    const mentions = (d: ReturnType<typeof doc>): string[] =>
      edgesOfSection(d, state, "auth.md", "sec-a01f22")
        .filter((r) => r.rel === "mentions")
        .map((r) => r.ref.sectionId);
    expect(mentions(doc())).toEqual(["sec-b1e8d4"]);
    const withoutLink = normalizeIds(
      parseDocument(NOTE.replace("[timeouts](auth.md#sec-b1e8d4)", "timeouts")),
      "auth.md",
    ).doc;
    expect(mentions(withoutLink)).toEqual([]);
  });
});

// Was: "every edge is stored at both ends" (mirrors). An edge is stored once,
// at its owner (ADR 0068, point 7); the far end learns about it from the index. The
// statements that remain: the owner holds it, the far end holds nothing, and
// a listing of the owner shows it next to the computed ones.
describe("a typed edge is stored once, at its owner", () => {
  it("lists stored edges after the computed ones, with their state", () => {
    const state = sec({
      id: "sec-a01f22",
      edges: [{ type: "see_also", to: "taflux://bnd_7f3a91/sec-999999", state: "proposed" }],
    });
    const all = edgesOfSection(doc(), state, "auth.md", "sec-a01f22");
    const stored = all.filter((e) => e.origin === "stored");
    expect(stored).toEqual([
      {
        rel: "see_also",
        ref: { bundleId: "bnd_7f3a91", file: "", sectionId: "sec-999999" },
        origin: "stored",
        state: "proposed",
      },
    ]);
    expect(all.indexOf(stored[0]!)).toBe(all.length - 1);
  });

  it("adding an edge twice is idempotent; a human's addition confirms a proposal", () => {
    let edges = addEdge([], "see_also", "sec-999999", "proposed");
    edges = addEdge(edges, "see_also", "sec-999999", "proposed");
    expect(edges).toHaveLength(1);
    edges = addEdge(edges, "see_also", "sec-999999", "confirmed");
    expect(edges[0]!.state).toBe("confirmed");
  });
});

describe("edges carry no trust of their own; the section settles them", () => {
  const edges: Edge[] = [
    { type: "see_also", to: "taflux://bnd_aaaaaa/sec-111111", state: "proposed" },
    { type: "see_also", to: "taflux://bnd_bbbbbb/sec-222222", state: "proposed" },
    { type: "see_also", to: "taflux://bnd_cccccc/sec-333333", state: "removed" },
    { type: "see_also", to: "taflux://bnd_dddddd/sec-444444", state: "confirmed" },
  ];

  it("settles a proposed edge only when the far section is already confirmed", () => {
    const out = settleEdgesOnReview(edges, "self.md", (ref) => ref.bundleId === "bnd_aaaaaa")!;
    expect(out.find((e) => e.to.endsWith("sec-111111"))!.state).toBe("confirmed");
    expect(out.find((e) => e.to.endsWith("sec-222222"))!.state).toBe("proposed");
  });

  it("carries out a removal unconditionally, so no tombstone can get stuck", () => {
    const out = settleEdgesOnReview(edges, "self.md", () => false)!;
    expect(out.some((e) => e.to.endsWith("sec-333333"))).toBe(false);
    expect(out.find((e) => e.to.endsWith("sec-444444"))!.state).toBe("confirmed");
  });

  it("drops a never-confirmed proposal outright instead of leaving a tombstone", () => {
    const proposed = addEdge([], "see_also", "sec-555555", "proposed");
    expect(removeEdge(proposed, "see_also", "sec-555555", false)).toEqual([]);
  });

  it("an agent's removal of a confirmed edge waits for a human; a human's is immediate", () => {
    const confirmed = addEdge([], "see_also", "sec-555555", "confirmed");
    expect(removeEdge(confirmed, "see_also", "sec-555555", false)).toEqual([
      { type: "see_also", to: "sec-555555", state: "removed" },
    ]);
    expect(removeEdge(confirmed, "see_also", "sec-555555", true)).toEqual([]);
  });

  it("refuses to remove an edge that does not exist", () => {
    expect(() => removeEdge([], "see_also", "sec-111111", true)).toThrow(WriteRuleError);
  });
});

describe("settle_relation decides an open edge, and only an open one", () => {
  // docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0:
  // whoever may confirm decides proposals and removal wishes; what already
  // holds she may not change this way (that is set_relation/delete_relation,
  // role maintainer).
  const edges: Edge[] = [
    { type: "verweist_auf", to: "sec-aaaaaa", state: "proposed", note: "weil" },
    { type: "ersetzt", to: "sec-bbbbbb", state: "removed" },
    { type: "verfeinert", to: "sec-cccccc", state: "confirmed" },
    // Hand-written header without a state: not open.
    { type: "alt", to: "sec-dddddd" } as Edge,
  ];
  const reason = (f: () => unknown): string | undefined => {
    try {
      f();
    } catch (e) {
      return (e as WriteRuleError).detail?.reason;
    }
    return undefined;
  };

  it("confirms a proposal (note kept) and keeps an edge an agent asked to remove", () => {
    const a = settleEdge(edges, "verweist_auf", "sec-aaaaaa", "confirm");
    expect(a.find((e) => e.to === "sec-aaaaaa")).toEqual({
      type: "verweist_auf",
      to: "sec-aaaaaa",
      state: "confirmed",
      note: "weil",
    });
    const b = settleEdge(edges, "ersetzt", "sec-bbbbbb", "confirm");
    expect(b.find((e) => e.to === "sec-bbbbbb")?.state).toBe("confirmed");
    // The others are left as they were, and the input is not changed.
    expect(a.filter((e) => e.to !== "sec-aaaaaa")).toEqual(edges.slice(1));
    expect(edges[0]!.state).toBe("proposed");
  });

  it("drops a rejected proposal and a removal wish that is granted", () => {
    expect(settleEdge(edges, "verweist_auf", "sec-aaaaaa", "reject").map((e) => e.to)).toEqual([
      "sec-bbbbbb",
      "sec-cccccc",
      "sec-dddddd",
    ]);
    expect(settleEdge(edges, "ersetzt", "sec-bbbbbb", "reject").map((e) => e.to)).toEqual([
      "sec-aaaaaa",
      "sec-cccccc",
      "sec-dddddd",
    ]);
  });

  it("refuses a confirmed edge, one without a state, and a missing one (fail-closed)", () => {
    for (const d of ["confirm", "reject"] as const) {
      expect(reason(() => settleEdge(edges, "verfeinert", "sec-cccccc", d))).toBe("edge_not_open");
      expect(reason(() => settleEdge(edges, "alt", "sec-dddddd", d))).toBe("edge_not_open");
      expect(reason(() => settleEdge(edges, "ersetzt", "sec-eeeeee", d))).toBe("edge_missing");
    }
  });
});

describe("a heading may not live inside a body", () => {
  it("finds ATX and setext headings and rejects the body", () => {
    const body = "Intro text.\n\n## Test 3\n\nthis is the content of test 2\n";
    expect(findHeadingsInBody(body)).toEqual([expect.objectContaining({ level: 2, title: "Test 3" })]);
    expect(() => assertNoHeadingInBody("t.md", "sec-a01f22", body)).toThrow(HeadingInBodyError);
  });

  it("promotes without duplicating: the parent is truncated in the same step", () => {
    const body = "Intro text.\n\n### Test 3\n\nthis is the content of test 2\n";
    const { doc: next, promoted } = promoteHeadings(doc(), "sec-a01f22", body);

    expect(promoted).toHaveLength(1);
    expect(promoted[0]!.title).toBe("Test 3");
    // Deeper than the h2 parent → a child of it.
    expect(promoted[0]!.depth).toBe(3);

    const parentBody = getSection(next, "sec-a01f22")!.body;
    expect(parentBody).toContain("Intro text.");
    expect(parentBody).not.toContain("Test 3");
    expect(parentBody).not.toContain("content of test 2");

    const child = getSection(next, promoted[0]!.id)!;
    expect(child.body.trim()).toBe("this is the content of test 2");

    // The whole document contains the moved text exactly once.
    const serialized = serializeDocument(next);
    expect(serialized.split("content of test 2").length - 1).toBe(1);
    // The parent keeps its id, so every reference to it survives.
    expect(listSections(next).map((s) => s.id)).toContain("sec-a01f22");
  });

  it("places an equal-or-shallower heading as a sibling, never above its parent", () => {
    const { promoted } = promoteHeadings(
      doc(),
      "sec-b1e8d4", // an h3
      "Text.\n\n# Shallow\n\nBody.\n",
    );
    expect(promoted[0]!.depth).toBe(3);
  });
});

describe("the vocabulary carries synonyms, and writes canonicalise", () => {
  const vocab = parseVocabulary(VOCAB);

  it("resolves a synonym to its primary term, case-insensitively", () => {
    expect(canonicalizeTerm(vocab, "type", "Guidance")).toBe("guideline");
    expect(canonicalizeTerm(vocab, "type", "guideline")).toBe("guideline");
    expect(canonicalizeTerm(vocab, "relation", "related")).toBe("see_also");
    expect(canonicalizeTerm(vocab, "type", "policy")).toBeUndefined();
  });

  it("adds a term and a synonym without disturbing the rest of the file", () => {
    const added = addTermToVocabularyMarkdown(VOCAB, {
      kind: "type",
      term: "policy",
      description: "A binding rule.",
      default_tier: "binding",
    });
    const v2 = parseVocabulary(added);
    expect(v2.types.get("policy")?.default_tier).toBe("binding");
    expect(added).toContain("# Vocabulary");

    const withSynonym = addTermToVocabularyMarkdown(added, {
      kind: "type",
      term: "regel",
      synonymOf: "policy",
    });
    expect(canonicalizeTerm(parseVocabulary(withSynonym), "type", "regel")).toBe("policy");
  });

  it("grows a bare string entry into a map when it gains a synonym", () => {
    const bare = "---\ntype: schema\nvocabulary:\n  tags: [security]\n---\n";
    const out = addTermToVocabularyMarkdown(bare, {
      kind: "tag",
      term: "infosec",
      synonymOf: "security",
    });
    expect(canonicalizeTerm(parseVocabulary(out), "tag", "infosec")).toBe("security");
  });

  it("refuses a synonym of a term that does not exist, and a duplicate term", () => {
    expect(() =>
      addTermToVocabularyMarkdown(VOCAB, {
        kind: "type",
        term: "x",
        synonymOf: "nonexistent",
      }),
    ).toThrow(WriteRuleError);
    expect(() => addTermToVocabularyMarkdown(VOCAB, { kind: "type", term: "guideline" })).toThrow(WriteRuleError);
  });
});

describe("a new term is checked against the ones already curated", () => {
  const vocab = parseVocabulary(VOCAB);

  it("says nothing to decide when the term already resolves", async () => {
    const p = await proposeTerm(vocab, "type", "richtlinie");
    expect(p.resolved_to).toBe("guideline");
    expect(p.near_misses).toEqual([]);
  });

  it("surfaces a near miss without an embedder, using the string metric", async () => {
    const p = await proposeTerm(vocab, "type", "guidelines", {
      threshold: 0.4,
    });
    expect(p.resolved_to).toBeUndefined();
    expect(p.near_misses[0]!.term).toBe("guideline");
    expect(p.near_misses[0]!.method).toBe("string");
    expect(p.question).toContain("synonym");
  });

  it("stays silent when nothing curated looks like the term", async () => {
    const p = await proposeTerm(vocab, "type", "zzzz_unrelated_xyz");
    expect(p.near_misses).toEqual([]);
    expect(p.known_terms).toContain("guideline");
  });

  it("keeps a string near miss the embedder cannot see", async () => {
    // A bag-of-words embedder reads "guideline" and "guidelines" as unrelated
    // tokens. Whichever metric sees more is the one that counts.
    const blind = {
      dimension: 3,
      embed: async (texts: string[]): Promise<number[][]> => texts.map((_, i) => (i === 0 ? [1, 0, 0] : [0, 1, 0])),
    };
    const p = await proposeTerm(vocab, "type", "guidelines", {
      embedder: blind,
      threshold: 0.6,
    });
    expect(p.near_misses[0]!.term).toBe("guideline");
    expect(p.near_misses[0]!.method).toBe("string");
  });

  it("uses the embedder when one is reachable and survives it failing", async () => {
    const embedder = {
      dimension: 3,
      // The candidate and `value` mean the same thing; nothing else is close.
      embed: async (texts: string[]): Promise<number[][]> =>
        texts.map((t) => (t.startsWith("value") || t.startsWith("wertvorstellung") ? [1, 0, 0] : [0, 1, 0])),
    };
    // "value" shares no letters with the candidate, so only the embedder can
    // put it forward — and it does.
    const p = await proposeTerm(vocab, "type", "wertvorstellung", {
      embedder,
      threshold: 0.6,
    });
    expect(p.near_misses[0]!.term).toBe("value");
    expect(p.near_misses[0]!.method).toBe("embedding");

    const broken = {
      dimension: 3,
      embed: async (): Promise<number[][]> => {
        throw new Error("ollama is down");
      },
    };
    const p2 = await proposeTerm(vocab, "type", "guidelines", {
      embedder: broken,
      threshold: 0.4,
    });
    expect(p2.near_misses[0]!.method).toBe("string");
  });

  it("scores an exact string higher than an unrelated one", () => {
    expect(trigramSimilarity("guideline", "guidelines")).toBeGreaterThan(trigramSimilarity("guideline", "quantum"));
  });
});

describe("the commit gate guards the header against drift", () => {
  const vocab = parseVocabulary(VOCAB);
  const gate = (over: Partial<SectionState>): void => {
    const note: NoteState = { sections: [sec({ id: "sec-a01f22", ...over })] };
    runCommitGate("auth.md", noteDoc({ body: "## Overview {#sec-a01f22}\n\nText.", note, vocab }), vocab);
  };

  // Was: "rejects a level mirror that no longer matches the heading". There
  // is no mirror any more; a `level` key is simply not canonical.
  it("has no level mirror that could drift: the key is refused", () => {
    expect(() => gate({ level: 2 } as unknown as Partial<SectionState>)).toThrow(/unknown key/);
  });

  it("rejects a section type that is not curated, and a stored synonym", () => {
    expect(() => gate({ type: "policy" })).toThrow(/not in the curated vocabulary/);
    expect(() => gate({ type: "guidance" })).toThrow(/synonym of "guideline"/);
    expect(() => gate({ type: "guideline" })).not.toThrow();
  });

  it("rejects an uncurated edge type and a stored derived one", () => {
    expect(() =>
      gate({
        edges: [{ type: "implies", to: "taflux://bnd_aaaaaa/sec-b1e8d4", state: "confirmed" }],
      }),
    ).toThrow(/not in the curated relation vocabulary/);
    expect(() =>
      gate({
        edges: [{ type: "mentions", to: "taflux://bnd_aaaaaa/sec-b1e8d4", state: "confirmed" }],
      }),
    ).toThrow(/computed on read/);
    expect(() =>
      gate({
        edges: [{ type: "see_also", to: "taflux://bnd_aaaaaa/sec-999999", state: "confirmed" }],
      }),
    ).not.toThrow();
  });

  // A stored edge names `sec-…` or `taflux://<bundle>/<section>`, nothing
  // else (docs/graveyard/entwurf/okf-links.md#tfx-0c5e7a3, E-L2, E-L3): not the former
  // `bnd_…:sec-…`, which is no URI, and not a path, which breaks on a move.
  it("rejects a malformed edge target, the former bnd_…:sec-… and a path; stores the taflux address", () => {
    for (const to of ["not-a-reference", "bnd_aaaaaa:sec-999999", "other.md#sec-999999", "/other.md#sec-999999"]) {
      expect(() => gate({ edges: [{ type: "see_also", to, state: "confirmed" }] }), to).toThrow(
        /is not sec-… or taflux:\/\/bnd_…\/sec-…/,
      );
    }
    expect(() =>
      gate({ edges: [{ type: "see_also", to: "taflux://bnd_aaaaaa/sec-999999", state: "confirmed" }] }),
    ).not.toThrow();
    expect(() => gate({ edges: [{ type: "see_also", to: "sec-a01f22", state: "confirmed" }] })).not.toThrow();
  });

  it("rejects the former bnd_…:sec-… as superseded_by; takes the taflux address", () => {
    const superseded = { validity: "superseded", retention: "history" } as const;
    expect(() => gate({ ...superseded, superseded_by: "bnd_aaaaaa:sec-999999" })).toThrow(
      /superseded_by must be sec-… or taflux:\/\/bnd_…\/sec-…/,
    );
    expect(() => gate({ ...superseded, superseded_by: "taflux://bnd_aaaaaa/sec-999999" })).not.toThrow();
  });
});

describe("import: text arrives, and nothing is invented to let it in", () => {
  const vocab = parseVocabulary(VOCAB);

  it("keeps a curated type and canonicalises a synonym", () => {
    const plan = planImport({
      markdown: "---\ntype: guidance\ntitle: X\n---\n\n## A\n\nText.\n",
      vocabulary: vocab,
    });
    expect(plan.type).toBe("guideline");
    expect(plan.usedFallbackType).toBe(false);
    expect(plan.tier).toBe("recommended");
  });

  it("falls back to the placeholder at the lowest tier for an uncurated type", () => {
    const plan = planImport({
      markdown: "---\ntype: runbook\n---\n\n## A\n\nText.\n",
      vocabulary: vocab,
    });
    expect(plan.type).toBe("unknown_type");
    // Nobody has said what this is, so it may carry no weight at all.
    expect(plan.tier).toBe("informational");
  });

  it("gives loose text before the first heading a note of its own", () => {
    const plan = planImport({
      markdown: "---\ntitle: Onboarding\ntype: guideline\n---\n\nLoose text.\n\n## Day one\n\nText.\n",
      vocabulary: vocab,
    });
    expect(plan.wrappedPreamble).toBe(true);
    // At the level the document goes on to use, so the structure stays flat.
    expect(plan.markdown).toContain("## Onboarding");
    expect(plan.markdown.indexOf("## Onboarding")).toBeLessThan(plan.markdown.indexOf("## Day one"));
  });

  it("stores no title that only repeats the first heading", () => {
    const fromHeading = planImport({
      markdown: "---\ntype: guideline\n---\n\n# Reisen\n\nText.\n",
      vocabulary: vocab,
    });
    expect(fromHeading.title).toBe("Reisen");
    expect(fromHeading.markdown).not.toMatch(/^title:/m);
    const same = planImport({
      markdown: "---\ntitle: reisen \ntype: guideline\n---\n\n# Reisen\n\nText.\n",
      vocabulary: vocab,
    });
    expect(same.markdown).not.toMatch(/^title:/m);
    // Wrapped around the preamble, the title is that heading.
    const wrapped = planImport({
      markdown: "---\ntitle: Onboarding\ntype: guideline\n---\n\nLoose.\n\n## Day one\n\nText.\n",
      vocabulary: vocab,
    });
    expect(wrapped.markdown).not.toMatch(/^title:/m);
  });

  it("keeps a title of its own from the source", () => {
    const plan = planImport({
      markdown: "---\ntitle: Reiseregeln\ntype: guideline\n---\n\n# Bahn\n\nText.\n",
      vocabulary: vocab,
    });
    expect(plan.markdown).toMatch(/^title: Reiseregeln$/m);
  });

  it("leaves a document that starts with a heading alone", () => {
    const plan = planImport({
      markdown: "---\ntype: guideline\n---\n\n## Day one\n\nText.\n",
      vocabulary: vocab,
    });
    expect(plan.wrappedPreamble).toBe(false);
    expect(plan.title).toBe("Day one");
  });

  it("drops uncurated tags and reports them", () => {
    const plan = planImport({
      markdown: "---\ntype: guideline\ntags: [security, kubernetes]\n---\n\n## A\n\nT.\n",
      vocabulary: vocab,
    });
    expect(plan.droppedTags).toEqual(["kubernetes"]);
    expect(plan.markdown).toContain("security");
    expect(plan.markdown).not.toContain("kubernetes");
  });

  // ADR 0096, points 3, 7 and 8. Both sides in one test: what describes
  // the note arrives, what claims trust or lifecycle stays out and is named.
  // Since ADR 0100, point 8, `sources` arrives too, with its footnotes.
  it("keeps description, resource, a single tag and sources; names trust, lifecycle and unknown keys as dropped", () => {
    const plan = planImport({
      markdown:
        "---\ntype: guideline\ntags: security\ndescription: Steps to triage an alert.\n" +
        "resource: https://example.org/runbook\nstatus: stable\n" +
        'generated: { by: "human:x", at: "2026-06-20T14:00:00Z" }\n' +
        'verified: { by: "human:x", at: "2026-06-25T09:00:00Z" }\n' +
        "stale_after: 2026-12-31\nsources: { id: s1, resource: https://example.org }\n" +
        "x-acme-owner: ops\n---\n\n## A\n\nT.[^s1]\n\n[^s1]: Example\n",
      vocabulary: vocab,
    });
    expect(plan.markdown).toMatch(/^description: Steps to triage an alert\.$/m);
    expect(plan.markdown).toMatch(/^resource: https:\/\/example\.org\/runbook$/m);
    expect(plan.markdown).toContain("security");
    for (const key of ["status", "generated", "verified", "stale_after", "sources", "x-acme-owner"]) {
      expect(plan.markdown).not.toMatch(new RegExp(`^${key}:`, "m"));
    }
    expect(plan.droppedFields).toEqual(["generated", "stale_after", "status", "verified", "x-acme-owner"]);
    // The entry arrives (a single map read as a list of one); the reference
    // stays, the definition leaves the text: the write path writes it from
    // the entry (docs/graveyard/entwurf/fussnoten-je-abschnitt.md#tfx-86b6f58, point 8).
    expect(plan.sources.map((s) => [s.id, s.resource])).toEqual([["s1", "https://example.org"]]);
    expect(plan.markdown).toContain("T.[^s1]");
    expect(plan.markdown).not.toContain("[^s1]: Example");
    expect(plan.footnotes.replaced).toEqual([{ label: "s1", text: "Example" }]);
  });

  it("seeds every note unconfirmed and human_only, pointing at its source", () => {
    const state = importedSectionState({
      id: "sec-a01f22",
      type: "guideline",
      classification: "internal",
      tier: "recommended",
      sourceId: "src-abcdef",
    });
    expect(state.verified).toBeUndefined();
    expect(state.curation).toBe("human_only");
    expect(state.origin).toBe("import");
    expect(state.sources).toEqual(["src-abcdef"]);
    expect(() => assertCreateInvariants(state)).not.toThrow();
  });

  it("refuses an empty file rather than creating an empty note", () => {
    expect(() => planImport({ markdown: "   \n", vocabulary: vocab })).toThrow(WriteRuleError);
  });
});
