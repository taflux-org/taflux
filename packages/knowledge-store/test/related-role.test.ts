import { describe, expect, it } from "vitest";

import {
  WriteRuleError,
  edgeClass,
  parseVocabulary,
  relationNames,
  relationRole,
} from "../src/index.js";

/**
 * The role `related` (ADR 0086): the one type allowed between two sections
 * in two bundles that each hold only for themselves. The code finds it by
 * its role, never by its name: every company names its types itself.
 */

const vocab = (relations: string) =>
  parseVocabulary(`---\ntype: schema\nvocabulary:\n  relations:\n${relations}---\n`);

describe("the role related (ADR 0086)", () => {
  it("is read from the vocabulary under any name, and counts as an edge without a role for confirming", () => {
    const v = vocab(
      "    - { term: hat_mit_zu_tun, reverse: hat_mit_zu_tun, role: related }\n" +
        "    - { term: beruht_auf, reverse: Grundlage für }\n" +
        "    - { term: verfeinert, reverse: verfeinert durch, role: refinement }\n",
    );
    expect(relationRole(v, "hat_mit_zu_tun")).toBe("related");
    expect(relationRole(v, "beruht_auf")).toBeUndefined();
    // ADR 0048, point 3: confirming a section confirms it on the way, like
    // «beruht_auf»; a refinement is confirmed only on purpose.
    expect(edgeClass(v, "hat_mit_zu_tun")).toBe(0);
    expect(edgeClass(v, "beruht_auf")).toBe(0);
    expect(edgeClass(v, "verfeinert")).toBe(1);
  });

  it("must read the same from both ends: a different reverse stops the vocabulary from loading, as a missing one does", () => {
    let caught: unknown;
    try {
      vocab("    - { term: betrifft, reverse: wird betroffen von, role: related }\n");
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(WriteRuleError);
    expect((caught as WriteRuleError).detail?.reason).toBe("vocab_related_reverse");
    // The same name at both ends loads.
    expect(() => vocab("    - { term: betrifft, reverse: betrifft, role: related }\n")).not.toThrow();
  });
});

describe("the names of an edge type from both ends (ADR 0044, docs/entwurf/kantenvorschlaege-ueberarbeitung.md#tfx-dafc4cd)", () => {
  it("a type that reads the same both ways appears once; one with a reverse appears twice, the reverse marked", () => {
    const v = vocab(
      "    - { term: betrifft, reverse: betrifft, role: related }\n" +
        "    - { term: verfeinert, reverse: verfeinert durch, role: refinement }\n",
    );
    expect(relationNames(v)).toEqual([
      { name: "betrifft", term: "betrifft", reversed: false },
      { name: "verfeinert", term: "verfeinert", reversed: false },
      { name: "verfeinert durch", term: "verfeinert", reversed: true },
    ]);
  });

  it("a reverse that is also another term, a synonym or another reverse is left out: nobody could tell which edge it means", () => {
    const v = vocab(
      "    - { term: stuetzt, reverse: Grundlage für }\n" +
        "    - { term: beruht_auf, reverse: Grundlage für }\n" +
        "    - { term: ersetzt, reverse: alt }\n" +
        "    - { term: neu, reverse: neu, synonyms: [alt] }\n" +
        "    - { term: verfeinert, reverse: betrifft }\n" +
        "    - { term: betrifft, reverse: betrifft }\n",
    );
    const names = relationNames(v).map((n) => n.name);
    expect(names).not.toContain("Grundlage für");
    expect(names).not.toContain("alt");
    // «betrifft» stays as the term itself; only the reverse of
    // «verfeinert» that clashes with it is left out.
    expect(relationNames(v).filter((n) => n.name === "betrifft")).toEqual([
      { name: "betrifft", term: "betrifft", reversed: false },
    ]);
    // The terms themselves are all there.
    for (const t of ["stuetzt", "beruht_auf", "ersetzt", "neu", "verfeinert", "betrifft"]) {
      expect(names).toContain(t);
    }
  });
});
