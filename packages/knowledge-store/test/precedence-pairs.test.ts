import { describe, it, expect } from "vitest";

import {
  parseVocabulary,
  termForRole,
  relationRole,
  vocabularyEntry,
  runCommitGate,
  serializeDocument,
  parseDocument,
  suggestPrecedence,
  BundleMap,
  RoleRegistry,
  type Edge,
} from "../src/index.js";
import { noteDoc, sec } from "./helpers.js";

/**
 * Precedence between two sections (docs/entwurf/vorrang.md): the vocabulary says
 * which relation term means contradiction, exception and supersession; the
 * gate keeps a pair either open or decided; the bundle structure suggests a
 * winner for the person resolving a contradiction.
 */

const vocab = (relations: string) =>
  parseVocabulary(
    `---\ntype: schema\nvocabulary:\n  types:\n    - type: guideline\n  relations:\n${relations}---\n`,
  );

const ROLES = vocab(
  "    - { term: widerspricht, role: contradiction, reverse: widerspricht }\n" +
    "    - { term: ausnahme_von, role: exception, reverse: gilt mit Ausnahme von }\n" +
    "    - { term: ersetzt, role: supersedes, reverse: abgelöst durch }\n" +
    "    - { term: verfeinert, role: refinement, reverse: verfeinert durch }\n" +
    "    - { term: betrifft, reverse: betrifft }\n",
);

describe("roles in the vocabulary", () => {
  it("names the term for each role, whatever it is called", () => {
    expect(termForRole(ROLES, "contradiction")).toBe("widerspricht");
    expect(termForRole(ROLES, "exception")).toBe("ausnahme_von");
    expect(termForRole(ROLES, "supersedes")).toBe("ersetzt");
    expect(termForRole(ROLES, "refinement")).toBe("verfeinert");
    expect(relationRole(ROLES, "verfeinert")).toBe("refinement");
    expect(relationRole(ROLES, "ausnahme_von")).toBe("exception");
    expect(relationRole(ROLES, "betrifft")).toBeUndefined();
    expect(vocabularyEntry(ROLES, "relation", "widerspricht")?.role).toBe(
      "contradiction",
    );
  });

  it("still knows a contradiction by the synonym `contradicts` when no term claims the role", () => {
    const old = vocab(
      "    - { term: widerspricht, synonyms: [contradicts], reverse: widerspricht }\n",
    );
    expect(termForRole(old, "contradiction")).toBe("widerspricht");
    expect(termForRole(old, "exception")).toBeUndefined();
  });

  it("two terms claiming one role: neither counts, and the gate says why", () => {
    const twice = vocab(
      "    - { term: widerspricht, role: contradiction, reverse: widerspricht }\n" +
        "    - { term: konflikt, role: contradiction, reverse: konflikt }\n",
    );
    expect(termForRole(twice, "contradiction")).toBeUndefined();
    const doc = noteDoc({
      body: "## A {#sec-aaaaaa}\n\nA.",
      note: { sections: [sec({ id: "sec-aaaaaa" })] },
    });
    expect(() => runCommitGate("k.md", doc, twice)).toThrow(
      /role "contradiction" is claimed by widerspricht, konflikt/,
    );
  });
});

describe("the gate keeps a pair either open or decided", () => {
  const body = "## A {#sec-aaaaaa}\n\nA.\n\n## B {#sec-bbbbbb}\n\nB.";
  const gate = (a: Edge[], b: Edge[] = []) =>
    runCommitGate(
      "k.md",
      parseDocument(
        serializeDocument(
          noteDoc({
            body,
            note: {
              sections: [
                sec({ id: "sec-aaaaaa", edges: a }),
                sec({ id: "sec-bbbbbb", edges: b }),
              ],
            },
          }),
        ),
      ),
      ROLES,
    );
  const e = (type: string, to: string, state: Edge["state"] = "confirmed") =>
    ({ type, to, state }) as Edge;

  it("passes an exception, and a contradiction, each on its own", () => {
    expect(() => gate([e("ausnahme_von", "sec-bbbbbb")])).not.toThrow();
    expect(() => gate([e("widerspricht", "sec-bbbbbb")])).not.toThrow();
  });

  it("refuses a pair that is both open and decided", () => {
    expect(() =>
      gate([e("widerspricht", "sec-bbbbbb"), e("ausnahme_von", "sec-bbbbbb")]),
    ).toThrow(/either open or decided/);
    // A removed contradiction (an agent asked to drop it) no longer counts.
    expect(() =>
      gate([
        e("widerspricht", "sec-bbbbbb", "removed"),
        e("ausnahme_von", "sec-bbbbbb"),
      ]),
    ).not.toThrow();
  });

  it("refuses two sections that are each an exception to the other", () => {
    expect(() =>
      gate(
        [e("ausnahme_von", "sec-bbbbbb")],
        [e("ausnahme_von", "sec-aaaaaa")],
      ),
    ).toThrow(/one of them has to win/);
  });
});

describe("the bundle structure suggests no winner, a person decides", () => {
  // Until 2026-11-18 the including bundle was suggested as the winner
  // (hint «includes»): internal included foundation, so internal won over a
  // recommendation there. Inclusions are retired (ADR 0017); bundles stand
  // side by side and the structure suggests no winner. Asserted the other
  // way round, so that bringing an order back is a visible decision.
  it("two bundles side by side: no winner, even where one used to include the other", () => {
    expect(
      suggestPrecedence(
        { bundle: "bundles/internal", tier: "recommended" },
        { bundle: "bundles/foundation", tier: "recommended" },
      ),
    ).toEqual({ winner: null, hint: "unordered" });
    expect(
      suggestPrecedence(
        { bundle: "bundles/foundation", tier: "recommended" },
        { bundle: "bundles/internal", tier: "recommended" },
      ),
    ).toEqual({ winner: null, hint: "unordered" });
  });

  it("a binding rule on either side is named: overruling it is a person's weighty call", () => {
    expect(
      suggestPrecedence(
        { bundle: "bundles/internal", tier: "recommended" },
        { bundle: "bundles/foundation", tier: "binding" },
      ),
    ).toEqual({ winner: null, hint: "binding" });
    expect(
      suggestPrecedence(
        { bundle: "bundles/internal", tier: "binding" },
        { bundle: "bundles/foundation" },
      ),
    ).toEqual({ winner: null, hint: "binding" });
  });

  it("inside one bundle only the content can decide", () => {
    expect(
      suggestPrecedence(
        { bundle: "bundles/foundation", tier: "binding" },
        { bundle: "bundles/foundation/" },
      ),
    ).toEqual({ winner: null, hint: "same_bundle" });
  });
});

describe("a refinement says both hold (ADR 0018)", () => {
  const body = "## A {#sec-aaaaaa}\n\nA.\n\n## B {#sec-bbbbbb}\n\nB.";
  const gate = (a: Edge[], b: Edge[] = []) =>
    runCommitGate(
      "k.md",
      parseDocument(
        serializeDocument(
          noteDoc({
            body,
            note: {
              sections: [
                sec({ id: "sec-aaaaaa", edges: a }),
                sec({ id: "sec-bbbbbb", edges: b }),
              ],
            },
          }),
        ),
      ),
      ROLES,
    );
  const e = (type: string, to: string, state: Edge["state"] = "confirmed") =>
    ({ type, to, state }) as Edge;

  it("passes a refinement on its own, and beside an edge without a role", () => {
    expect(() => gate([e("verfeinert", "sec-bbbbbb")])).not.toThrow();
    expect(() =>
      gate([e("verfeinert", "sec-bbbbbb"), e("betrifft", "sec-bbbbbb")]),
    ).not.toThrow();
  });

  it("refuses a refinement beside a contradiction or an exception of the same pair, in either direction", () => {
    expect(() =>
      gate([e("verfeinert", "sec-bbbbbb"), e("widerspricht", "sec-bbbbbb")]),
    ).toThrow(/a refinement says both hold/);
    expect(() =>
      gate([e("verfeinert", "sec-bbbbbb")], [e("ausnahme_von", "sec-aaaaaa")]),
    ).toThrow(/a refinement says both hold/);
    // A removed contradiction no longer counts.
    expect(() =>
      gate([
        e("verfeinert", "sec-bbbbbb"),
        e("widerspricht", "sec-bbbbbb", "removed"),
      ]),
    ).not.toThrow();
  });

  it("refuses two sections that refine each other", () => {
    expect(() =>
      gate([e("verfeinert", "sec-bbbbbb")], [e("verfeinert", "sec-aaaaaa")]),
    ).toThrow(/refine each other/);
  });
});

describe("an edge may point into a bundle with a narrower reader circle (ADR 0017)", () => {
  // Until 2026-11-18 the gate (stage 2d) refused this edge: an edge could
  // only point into the own bundle or an included one whose readers covered
  // the own. Retired with the inclusions; whoever may not read the far end
  // does not see the edge (asserted in the server's reader-circle tests).
  it("passes an edge from a bundle everyone reads into one only a project reads", () => {
    const roles = new RoleRegistry({ "projekt-a": [] });
    const bundles = new BundleMap(
      [
        { path: "regeln", bundle_id: "bnd_00aa01", readers: ["everyone"] },
        { path: "projekt-a", bundle_id: "bnd_00aa02", readers: ["projekt-a"] },
      ],
      roles,
    );
    const doc = parseDocument(
      serializeDocument(
        noteDoc({
          body: "## A {#sec-aaaaaa}\n\nA.",
          note: {
            sections: [
              sec({
                id: "sec-aaaaaa",
                edges: [
                  {
                    type: "betrifft",
                    to: "bnd_00aa02:sec-cccccc",
                    state: "confirmed",
                  } as Edge,
                ],
              }),
            ],
          },
        }),
      ),
    );
    expect(() =>
      runCommitGate("regeln/k.md", doc, ROLES, { bundles }),
    ).not.toThrow();
  });
});
