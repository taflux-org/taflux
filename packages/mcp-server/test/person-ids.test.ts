import { describe, expect, it } from "vitest";
import { GROSS_PEOPLE } from "../src/demo/fixture-gross.js";
import { PersonIdsError, readPersonIds } from "../src/demo/person-ids.js";

/**
 * `taflux demo init --ids <file>` (docs/graveyard/entwurf/demo-ausbau.md#tfx-ae346ec):
 * the demo is built with the identifiers an identity provider gave the
 * persons. A file that does not name every person, or names one twice,
 * is refused as a whole: some persons would match the sign-in and others
 * would not, and nobody would see which.
 */
const all = Object.keys(GROSS_PEOPLE)
  .map((p, i) => `${p}: id${i}`)
  .join("\n");

describe("the identifiers of the demo's persons", () => {
  it("one per person", () => {
    const ids = readPersonIds(all, GROSS_PEOPLE);
    expect(ids["thomas.wyss"]).toBe(`id${Object.keys(GROSS_PEOPLE).indexOf("thomas.wyss")}`);
    expect(Object.keys(ids).sort()).toEqual(Object.keys(GROSS_PEOPLE).sort());
  });

  it.each([
    ["a person missing", all.split("\n").slice(1).join("\n"), /no identifier for andrea\.keller/],
    ["an unknown person", `${all}\nniemand: x`, /"niemand" is no person/],
    ["the same identifier twice", all.replace("id1", "id0"), /same identifier/],
    ["an identifier with a colon", all.replace("id0", '"a:b"'), /is no identifier/],
    ["an empty identifier", all.replace("id0", '""'), /is no identifier/],
  ])("refused: %s", (_n, text, msg) => {
    expect(() => readPersonIds(text, GROSS_PEOPLE)).toThrow(PersonIdsError);
    expect(() => readPersonIds(text, GROSS_PEOPLE)).toThrow(msg);
  });
});
