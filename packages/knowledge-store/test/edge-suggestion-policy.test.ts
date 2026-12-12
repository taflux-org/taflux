import { describe, it, expect } from "vitest";

import {
  EdgeSuggestionPolicyError,
  bundleTakesPart,
  parseEdgeSuggestionPolicy,
  parseVocabulary,
  relationsFor,
  serializeEdgeSuggestionPolicy,
} from "../src/index.js";

/**
 * schema/edge-suggestions.md (ADR 0085): what the language model may
 * suggest. Read exactly or not at all: a typo must never widen what the
 * model reads or who is shown a suggestion.
 */

const VOCAB = parseVocabulary(`---
type: schema
vocabulary:
  types:
    - type: guideline
  relations:
    - { term: betrifft, reverse: betrifft }
    - { term: ersetzt, reverse: abgelöst durch, role: supersedes }
    - { term: verfeinert, reverse: verfeinert durch, role: refinement }
    - { term: widerspricht, reverse: widerspricht, role: contradiction }
    - { term: ausnahme_von, reverse: gilt mit Ausnahme von, role: exception }
---
`);

const file = (block: string, body = "Schlage nur vor, was ein Mensch sofort versteht.") =>
  `---\ntype: schema\nedge_suggestions:\n${block}---\n\n${body}\n`;

describe("the policy of edge suggestions (ADR 0085)", () => {
  it("no file: nothing is suggested; a file without the key, an unknown key or a value out of range is refused", () => {
    expect(parseEdgeSuggestionPolicy(null)).toBeNull();
    expect(() => parseEdgeSuggestionPolicy("---\ntype: schema\n---\n")).toThrow(EdgeSuggestionPolicyError);
    // A typo of across_bundles must not fall back to a default.
    expect(() => parseEdgeSuggestionPolicy(file("  accross_bundles: true\n"))).toThrow(/unknown key/);
    expect(() => parseEdgeSuggestionPolicy(file("  across_bundles: yes please\n"))).toThrow(/true or false/);
    expect(() => parseEdgeSuggestionPolicy(file("  candidates: 50\n"))).toThrow(/1 to 20/);
    expect(() => parseEdgeSuggestionPolicy(file("  bundles:\n    - path: a\n      enabeld: false\n"))).toThrow(/unknown key/);
    expect(() =>
      parseEdgeSuggestionPolicy(file("  bundles:\n    - path: a\n    - path: a\n")),
    ).toThrow(/twice/);
  });

  it("reads the limits and the task; defaults where a key is absent", () => {
    const p = parseEdgeSuggestionPolicy(
      file("  candidates: 3\n  across_bundles: true\n  relations: [betrifft]\n  visible_to_groups: [pflege]\n"),
    )!;
    expect(p.candidates).toBe(3);
    expect(p.across_bundles).toBe(true);
    expect(p.list_days).toBe(30);
    expect(p.quiet_minutes).toBe(5);
    expect(p.visible_to_groups).toEqual(["pflege"]);
    expect(p.instructions).toBe("Schlage nur vor, was ein Mensch sofort versteht.");
  });

  it("relation types per bundle: the bundle's own, else the default; never derived ones, the exception or names outside the vocabulary", () => {
    const p = parseEdgeSuggestionPolicy(
      file(
        "  relations: [betrifft, ersetzt, ausnahme_von, parent, gibtsnicht]\n" +
          "  bundles:\n" +
          "    - path: brandschutz\n      relations: [ersetzt, widerspricht]\n" +
          "    - path: personal\n      enabled: false\n",
      ),
    )!;
    expect(relationsFor(p, "tragwerk", VOCAB)).toEqual(["betrifft", "ersetzt"]);
    expect(relationsFor(p, "brandschutz", VOCAB)).toEqual(["ersetzt", "widerspricht"]);
    expect(relationsFor(p, "personal", VOCAB)).toEqual([]);
    expect(bundleTakesPart(p, "personal")).toBe(false);
    expect(bundleTakesPart(p, "tragwerk")).toBe(true);
  });

  it("written back, it reads the same", () => {
    const p = parseEdgeSuggestionPolicy(
      file("  max_open_per_section: 2\n  bundles:\n    - path: personal\n      enabled: false\n"),
    )!;
    expect(parseEdgeSuggestionPolicy(serializeEdgeSuggestionPolicy(p))).toEqual(p);
  });
});
