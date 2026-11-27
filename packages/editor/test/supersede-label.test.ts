import { describe, it, expect } from "vitest";

import { edgeBriefs, type Corpus } from "../src/lib/corpus.js";
import { edgeName, reverseNames, supersedeTypes } from "../src/lib/edges.js";

/**
 * A supersession read from the old section (decided 2026-11-25): the edge
 * points from the new section to the old one, and at the old one it is
 * «abgelöst durch», not «← ersetzt». Since ADR 0044 the name of each end
 * comes from the vocabulary (`reverse`), not from the role.
 */
describe("a supersession, read from both ends", () => {
  it("the term with role supersedes is found", () => {
    expect(
      supersedeTypes([
        { term: "ersetzt", role: "supersedes", synonyms: [], description: "" },
        { term: "beruht_auf", synonyms: [], description: "" },
      ] as never),
    ).toEqual(["ersetzt"]);
  });

  it("both ends carry the role; only the new one holds the edge", () => {
    const corpus = {
      notes: [
        {
          file: "normen/neu.md",
          sections: [
            {
              id: "sec-neu",
              title: "Rauch- und Wärmeabzug",
              state: { edges: [{ type: "ersetzt", to: "sec-alt", state: "confirmed" }] },
            },
          ],
        },
        {
          file: "normen/alt.md",
          sections: [{ id: "sec-alt", title: "nach der alten Ausgabe", state: {} }],
        },
      ],
      supersedeTypes: ["ersetzt"],
      reverseNames: { ersetzt: "abgelöst durch" },
    } as unknown as Corpus;
    const briefs = edgeBriefs(corpus);
    expect(briefs.get("sec-neu")).toMatchObject([
      { dir: "out", name: "ersetzt", role: "supersedes", title: "nach der alten Ausgabe" },
    ]);
    expect(briefs.get("sec-alt")).toMatchObject([
      {
        dir: "in",
        name: "abgelöst durch",
        role: "supersedes",
        title: "Rauch- und Wärmeabzug",
        file: "normen/neu.md",
      },
    ]);
  });
});

/**
 * Every edge's name from both ends (ADR 0044). «← hat Ausnahme» at the rule
 * was not understood (user, 2026-11-25); «gilt mit Ausnahme von» is. A
 * symmetric term names itself at both ends.
 */
describe("the name of an edge, read from each end", () => {
  const reverse = reverseNames([
    { term: "ausnahme_von", reverse: "gilt mit Ausnahme von", synonyms: [] },
    { term: "widerspricht", reverse: "widerspricht", synonyms: [] },
    { term: "alt", synonyms: [] },
  ]);

  it("holder: the term; target: the reverse name", () => {
    expect(edgeName("ausnahme_von", false, reverse)).toBe("ausnahme von");
    expect(edgeName("ausnahme_von", true, reverse)).toBe("gilt mit Ausnahme von");
  });

  it("a symmetric term reads the same at both ends", () => {
    expect(edgeName("widerspricht", true, reverse)).toBe("widerspricht");
  });

  it("only an unreadable vocabulary leaves the old «← term»", () => {
    expect(edgeName("alt", true, reverse)).toBe("← alt");
    expect(edgeName("ausnahme_von", true, undefined)).toBe("← ausnahme von");
  });
});
