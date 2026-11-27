import { describe, it, expect } from "vitest";
import {
  addTermToVocabularyMarkdown,
  removeTermFromVocabularyMarkdown,
  canonicalizeTerm,
  synonymsOf,
  describeTerm,
  parseVocabulary,
  defaultTierForType,
  defaultReviewIntervalForType,
  curationCapForType,
  vocabularyEntry,
} from "../src/index.js";

const VOCAB_MD = `---
type: schema
vocabulary:
  types:
    - type: guideline
      default_tier: recommended
      default_review_interval: 3M
      curation_cap: human_on_doubt
    - type: value
      default_tier: binding
    - concept
  tags: [security, onboarding]
---

## Terms
`;

describe("parseVocabulary", () => {
  it("reads per-type defaults and tags", () => {
    const v = parseVocabulary(VOCAB_MD);
    expect(defaultTierForType(v, "guideline")).toBe("recommended");
    expect(defaultReviewIntervalForType(v, "guideline")).toBe("3M");
    expect(curationCapForType(v, "guideline")).toBe("human_on_doubt");
    expect(defaultTierForType(v, "value")).toBe("binding");
    expect(defaultReviewIntervalForType(v, "value")).toBeUndefined();
    expect(v.types.has("concept")).toBe(true);
    expect(v.tags.has("security")).toBe(true);
    expect(v.reserved.has("view")).toBe(true);
    expect(v.reserved.has("schema")).toBe(true);
  });

  it("tolerates a missing vocabulary block", () => {
    const v = parseVocabulary("---\ntype: schema\n---\n");
    expect(v.types.size).toBe(0);
    expect(v.tags.size).toBe(0);
  });
});

describe("seeding an empty vocabulary", () => {
  it("adds the first term, where no vocabulary block exists yet", () => {
    // The first term of a bundle creates the `vocabulary` block.
    const empty = `---\ntype: schema\n---\n\n# Vocabulary\n`;
    const out = addTermToVocabularyMarkdown(empty, {
      kind: "type",
      term: "guideline",
      description: "A rule people follow.",
    });
    const vocab = parseVocabulary(out);
    expect(vocab.types.has("guideline")).toBe(true);
    expect(describeTerm(vocab, "type", "guideline")).toBe(
      "A rule people follow.",
    );
  });

  it("adds a first tag and a first relation the same way", () => {
    let md = `---\ntype: schema\n---\n\n# Vocabulary\n`;
    md = addTermToVocabularyMarkdown(md, { kind: "tag", term: "steuern" });
    md = addTermToVocabularyMarkdown(md, {
      kind: "relation",
      term: "see_also",
      reverse: "see also",
    });
    const vocab = parseVocabulary(md);
    expect(vocab.tags.has("steuern")).toBe(true);
    expect(vocab.relations.has("see_also")).toBe(true);
  });

  it("keeps working for the second term, once the block exists", () => {
    let md = `---\ntype: schema\n---\n\n# Vocabulary\n`;
    md = addTermToVocabularyMarkdown(md, { kind: "type", term: "guideline" });
    md = addTermToVocabularyMarkdown(md, { kind: "type", term: "principle" });
    const vocab = parseVocabulary(md);
    expect(vocab.types.has("guideline")).toBe(true);
    expect(vocab.types.has("principle")).toBe(true);
  });
});

describe("merging a term, then retiring it", () => {
  const seed = (): string => {
    let md = `---\ntype: schema\n---\n\n# V\n`;
    md = addTermToVocabularyMarkdown(md, { kind: "type", term: "guideline" });
    md = addTermToVocabularyMarkdown(md, { kind: "type", term: "xxx" });
    return md;
  };

  it("absorbs the primary entry instead of recording the name twice", () => {
    // A merge starts from a term that is a primary. Adding the synonym without
    // removing that entry left one name recorded twice — as its own type and as
    // a synonym of another — so "remove it" could only ever delete half.
    const merged = addTermToVocabularyMarkdown(seed(), {
      kind: "type",
      term: "xxx",
      synonymOf: "guideline",
    });
    const vocab = parseVocabulary(merged);
    expect(vocab.types.has("xxx")).toBe(false);
    expect(synonymsOf(vocab, "type", "guideline")).toContain("xxx");
    expect(canonicalizeTerm(vocab, "type", "xxx")).toBe("guideline");
  });

  it("carries the merged term's own synonyms over rather than orphaning them", () => {
    let md = seed();
    md = addTermToVocabularyMarkdown(md, {
      kind: "type",
      term: "yyy",
      synonymOf: "xxx",
    });
    md = addTermToVocabularyMarkdown(md, {
      kind: "type",
      term: "xxx",
      synonymOf: "guideline",
    });
    const vocab = parseVocabulary(md);
    // Both old spellings still resolve; the entry that held one of them is gone.
    expect(canonicalizeTerm(vocab, "type", "xxx")).toBe("guideline");
    expect(canonicalizeTerm(vocab, "type", "yyy")).toBe("guideline");
  });

  it("removing a merged term also removes the synonym, so it can be recreated", () => {
    // Removing only the primary reported success while the name still resolved:
    // the term could neither be used nor created again, and nothing said why.
    let md = addTermToVocabularyMarkdown(seed(), {
      kind: "type",
      term: "xxx",
      synonymOf: "guideline",
    });
    md = removeTermFromVocabularyMarkdown(md, "type", "xxx");
    const vocab = parseVocabulary(md);
    expect(canonicalizeTerm(vocab, "type", "xxx")).toBeUndefined();
    expect(vocab.types.has("guideline")).toBe(true);

    // And the round trip closes: the name is free again.
    const again = addTermToVocabularyMarkdown(md, {
      kind: "type",
      term: "xxx",
    });
    expect(parseVocabulary(again).types.has("xxx")).toBe(true);
  });
});

// Every relation term names the edge read from its target (ADR 0044), so
// both ends read the right way round. Both halves: with it the vocabulary
// loads and says it; without it, it is refused, and so is a new term.
describe("a relation term needs its name read from the target (reverse)", () => {
  const schema = (relations: string): string =>
    `---\ntype: schema\nvocabulary:\n  relations:\n${relations}---\n`;

  it("is read with the term", () => {
    const v = parseVocabulary(
      schema("    - { term: ausnahme_von, role: exception, reverse: gilt mit Ausnahme von }\n"),
    );
    expect(v.relations.get("ausnahme_von")?.reverse).toBe("gilt mit Ausnahme von");
    expect(vocabularyEntry(v, "relation", "ausnahme_von")?.reverse).toBe(
      "gilt mit Ausnahme von",
    );
  });

  it("a vocabulary with a relation without it is refused, naming the terms", () => {
    let caught: unknown;
    try {
      parseVocabulary(
        schema("    - { term: betrifft, reverse: betrifft }\n    - beruht_auf\n    - { term: ersetzt }\n"),
      );
    } catch (e) {
      caught = e;
    }
    expect((caught as { detail?: { reason?: string } }).detail?.reason).toBe(
      "vocab_reverse_missing",
    );
    expect((caught as Error).message).toContain("beruht_auf, ersetzt");
  });

  it("a new relation is added only with it; a synonym needs none", () => {
    const md = `---\ntype: schema\n---\n`;
    expect(() =>
      addTermToVocabularyMarkdown(md, { kind: "relation", term: "beruht_auf" }),
    ).toThrow(/reverse/);
    const added = addTermToVocabularyMarkdown(md, {
      kind: "relation",
      term: "beruht_auf",
      reverse: "Grundlage für",
    });
    expect(parseVocabulary(added).relations.get("beruht_auf")?.reverse).toBe(
      "Grundlage für",
    );
    const synonym = addTermToVocabularyMarkdown(added, {
      kind: "relation",
      term: "basiert_auf",
      synonymOf: "beruht_auf",
    });
    expect(parseVocabulary(synonym).relations.get("beruht_auf")?.synonyms).toContain(
      "basiert_auf",
    );
  });
});
