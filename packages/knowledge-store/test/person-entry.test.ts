import { describe, it, expect } from "vitest";

import {
  BundleMap,
  RoleRegistry,
  personEntry,
  personMayRead,
  readableBundlesFor,
  type Person,
} from "../src/index.js";

/**
 * A single person in a reader circle, for «My area» (ADR 0078): the entry
 * `person:<id>` takes in exactly the person with that id from the identity
 * provider. A group that only looks like such an entry takes in nobody, so
 * neither the IdP nor `schema/roles.md` can make someone a stand-in.
 */

const ANNA: Person = { id: "anna-id", name: "Anna", groups: ["team"] };
const BEN: Person = { id: "ben-id", name: "Ben", groups: ["team"] };

describe("person entry in readers", () => {
  it("names the person by her id", () => {
    expect(personEntry(ANNA)).toBe("person:anna-id");
  });

  it("the person herself reads, another member of her groups does not", () => {
    const readers = [personEntry(ANNA)];
    expect(personMayRead(readers, ANNA)).toBe(true);
    expect(personMayRead(readers, BEN)).toBe(false);
  });

  it("a group from the identity provider named like the entry grants nothing", () => {
    const forged: Person = {
      id: "mallory-id",
      name: "Mallory",
      groups: ["person:anna-id"],
    };
    expect(personMayRead(["person:anna-id"], forged)).toBe(false);
  });

  it("a group in schema/roles.md named like the entry is not declared", () => {
    const roles = new RoleRegistry({ "person:anna-id": ["ben-id"] });
    expect(roles.has("person:anna-id")).toBe(false);
  });

  it("the search reads the area only for its person", () => {
    const map = new BundleMap(
      [
        { path: "bereiche/anna-id", bundle_id: "bnd_anna", readers: ["person:anna-id"] },
        { path: "team", bundle_id: "bnd_team", readers: ["team"] },
      ],
      new RoleRegistry({ team: ["anna-id", "ben-id"] }),
    );
    expect(readableBundlesFor(map, ANNA).ids).toEqual(["bnd_anna", "bnd_team"]);
    expect(readableBundlesFor(map, BEN).ids).toEqual(["bnd_team"]);
  });

  it("an area is never covered by a group, even one she belongs to", () => {
    // Strict (ADR 0078): the entry has no members, so only the entry
    // itself or `everyone` covers it.
    const roles = new RoleRegistry({ team: ["anna-id", "ben-id"] });
    expect(roles.covers(["team"], ["person:anna-id"])).toBe(false);
    expect(roles.covers(["person:anna-id"], ["person:anna-id"])).toBe(true);
  });
});
