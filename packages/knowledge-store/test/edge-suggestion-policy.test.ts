import { describe, it, expect } from "vitest";

import {
  EDGE_SUGGESTION_MIGRATION_SCRIPT,
  EdgeSuggestionPolicyError,
  bundlePairTakesPart,
  bundleTakesPart,
  parseEdgeSuggestionPolicy,
  parseVocabulary,
  serializeEdgeSuggestionPolicy,
  suggestableRelations,
} from "../src/index.js";

/**
 * schema/edge-suggestions.md (ADR 0085, ADR 0087): what the language model
 * may suggest. Read exactly or not at all: a typo must never widen what
 * the model reads or who is shown a suggestion.
 */

const VOCAB = parseVocabulary(`---
type: schema
vocabulary:
  types:
    - type: guideline
  relations:
    - { term: betrifft, reverse: betrifft, role: related }
    - { term: ersetzt, reverse: abgelöst durch, role: supersedes }
    - { term: verfeinert, reverse: verfeinert durch, role: refinement }
    - { term: widerspricht, reverse: widerspricht, role: contradiction }
    - { term: ausnahme_von, reverse: gilt mit Ausnahme von, role: exception }
    - { term: beruht_auf, reverse: Grundlage für }
---
`);

const file = (block: string, body = "Schlage nur vor, was ein Mensch sofort versteht.") =>
  `---\ntype: schema\nedge_suggestions:\n${block}---\n\n${body}\n`;

const TRAGWERK = { bundle_id: "bnd_00aa01", readers: ["everyone"] };
const PERSONAL = { bundle_id: "bnd_00aa02", readers: ["geschaeftsleitung"] };
const VORLAGEN = { bundle_id: "bnd_00aa03", readers: ["everyone"] };
const AREA = { bundle_id: "bnd_00aa04", readers: ["person:anna"] };

describe("the policy of edge suggestions (ADR 0085, ADR 0087)", () => {
  it("no file: nothing is suggested; a file without the key, an unknown key or a value out of range is refused", () => {
    expect(parseEdgeSuggestionPolicy(null)).toBeNull();
    expect(() => parseEdgeSuggestionPolicy("---\ntype: schema\n---\n")).toThrow(EdgeSuggestionPolicyError);
    // A typo of across_bundles must not fall back to a default.
    expect(() => parseEdgeSuggestionPolicy(file("  accross_bundles: true\n"))).toThrow(/unknown key/);
    expect(() => parseEdgeSuggestionPolicy(file("  across_bundles: yes please\n"))).toThrow(/true or false/);
    expect(() => parseEdgeSuggestionPolicy(file("  my_areas: nein\n"))).toThrow(/true or false/);
    expect(() => parseEdgeSuggestionPolicy(file("  candidates: 50\n"))).toThrow(/1 to 20/);
    expect(() =>
      parseEdgeSuggestionPolicy(file("  excluded_bundles:\n    - bundle_id: bnd_00aa02\n      enabeld: false\n")),
    ).toThrow(/unknown key/);
    expect(() =>
      parseEdgeSuggestionPolicy(
        file("  excluded_bundles:\n    - bundle_id: bnd_00aa02\n    - bundle_id: bnd_00aa02\n"),
      ),
    ).toThrow(/twice/);
  });

  it("an entry that names a bundle by its path only is refused: it would exclude nothing, and the bundle would take part", () => {
    expect(() =>
      parseEdgeSuggestionPolicy(file("  excluded_bundles:\n    - path: personal\n")),
    ).toThrow(/bundle_id/);
    expect(() =>
      parseEdgeSuggestionPolicy(file("  within_bundle_only:\n    - bundle_id: vorlagen\n")),
    ).toThrow(/bundle_id/);
  });

  // The old format (ADR 0085): relation types per bundle and `bundles[]`
  // with `enabled`. Refused, not ignored (docs/entwurf/kantenvorschlaege-ueberarbeitung.md#tfx-1ffcd54):
  // read as «no longer meant», `enabled: false` would let an excluded
  // bundle take part again. The refusal names the script that rewrites it.
  it("a file of the old format is refused as a whole and names the migration script", () => {
    for (const block of [
      "  relations: [betrifft]\n",
      "  bundles:\n    - path: personal\n      enabled: false\n",
    ]) {
      expect(() => parseEdgeSuggestionPolicy(file(block))).toThrow(EDGE_SUGGESTION_MIGRATION_SCRIPT);
    }
  });

  it("reads the limits, the lists and the task; defaults where a key is absent: across bundles and the areas take part", () => {
    const p = parseEdgeSuggestionPolicy(
      file(
        "  candidates: 3\n  visible_to_groups: [pflege]\n" +
          "  excluded_bundles:\n    - bundle_id: bnd_00aa02\n      path: personal\n" +
          "  within_bundle_only:\n    - bundle_id: bnd_00aa03\n",
      ),
    )!;
    expect(p.candidates).toBe(3);
    expect(p.across_bundles).toBe(true);
    expect(p.my_areas).toBe(true);
    expect(p.list_days).toBe(30);
    expect(p.quiet_minutes).toBe(5);
    expect(p.visible_to_groups).toEqual(["pflege"]);
    expect(p.excluded_bundles).toEqual([{ bundle_id: "bnd_00aa02", path: "personal" }]);
    expect(p.within_bundle_only).toEqual([{ bundle_id: "bnd_00aa03" }]);
    expect(p.instructions).toBe("Schlage nur vor, was ein Mensch sofort versteht.");
  });

  it("who takes part: an excluded bundle never, a personal area only with my_areas; a file in no bundle never", () => {
    const p = parseEdgeSuggestionPolicy(
      file("  excluded_bundles:\n    - bundle_id: bnd_00aa02\n      path: ein-alter-name\n"),
    )!;
    // The id decides, not the path: renamed, the bundle stays excluded.
    expect(bundleTakesPart(p, PERSONAL)).toBe(false);
    expect(bundleTakesPart(p, TRAGWERK)).toBe(true);
    expect(bundleTakesPart(p, AREA)).toBe(true);
    expect(bundleTakesPart(p, undefined)).toBe(false);
    const noAreas = parseEdgeSuggestionPolicy(file("  my_areas: false\n"))!;
    expect(bundleTakesPart(noAreas, AREA)).toBe(false);
    expect(bundleTakesPart(noAreas, TRAGWERK)).toBe(true);
  });

  it("pairs: within a bundle always; across only with across_bundles and only if neither is «only within», in both directions", () => {
    const p = parseEdgeSuggestionPolicy(
      file("  within_bundle_only:\n    - bundle_id: bnd_00aa03\n"),
    )!;
    expect(bundlePairTakesPart(p, VORLAGEN, VORLAGEN)).toBe(true);
    expect(bundlePairTakesPart(p, VORLAGEN, TRAGWERK)).toBe(false);
    expect(bundlePairTakesPart(p, TRAGWERK, VORLAGEN)).toBe(false);
    expect(bundlePairTakesPart(p, TRAGWERK, AREA)).toBe(true);
    const within = parseEdgeSuggestionPolicy(file("  across_bundles: false\n"))!;
    expect(bundlePairTakesPart(within, TRAGWERK, AREA)).toBe(false);
    expect(bundlePairTakesPart(within, TRAGWERK, TRAGWERK)).toBe(true);
  });

  it("a bundle in both lists counts as excluded, and is written back only there", () => {
    const p = parseEdgeSuggestionPolicy(
      file(
        "  excluded_bundles:\n    - bundle_id: bnd_00aa03\n" +
          "  within_bundle_only:\n    - bundle_id: bnd_00aa03\n",
      ),
    )!;
    expect(bundleTakesPart(p, VORLAGEN)).toBe(false);
    expect(bundlePairTakesPart(p, VORLAGEN, VORLAGEN)).toBe(false);
    const back = parseEdgeSuggestionPolicy(serializeEdgeSuggestionPolicy(p))!;
    expect(back.excluded_bundles).toEqual([{ bundle_id: "bnd_00aa03" }]);
    expect(back.within_bundle_only).toEqual([]);
  });

  it("the model is offered every curated type, also those with a role; never a derived one", () => {
    const offered = suggestableRelations(VOCAB);
    expect(offered).toEqual(
      ["ausnahme_von", "beruht_auf", "betrifft", "ersetzt", "verfeinert", "widerspricht"],
    );
    expect(offered).not.toContain("parent");
    expect(offered).not.toContain("mentions");
  });

  it("written back, it reads the same", () => {
    const p = parseEdgeSuggestionPolicy(
      file(
        "  max_open_per_section: 2\n  my_areas: false\n  across_bundles: false\n" +
          "  excluded_bundles:\n    - bundle_id: bnd_00aa02\n      path: personal\n",
      ),
    )!;
    expect(parseEdgeSuggestionPolicy(serializeEdgeSuggestionPolicy(p))).toEqual(p);
  });
});
