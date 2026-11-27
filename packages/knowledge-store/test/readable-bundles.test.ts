import { describe, it, expect } from "vitest";

import {
  BundleMap,
  RoleRegistry,
  personForActor,
  readableBundlesFor,
  type Person,
  type BundleInfo,
  type IndexPort,
  type QueryOptions,
  type ReadableBundles,
} from "../src/index.js";

/**
 * Which bundles a search may draw from (Meilenstein 5, 2026-11-16).
 *
 * Before: `readers` in each manifest was checked when a reference or an
 * inclusion was committed, but no search consulted it — `visibleSearchSpace`
 * existed and had no caller. These tests hold the rule as a table, and the
 * type tests hold that a search cannot be written without the list.
 */

function bundle(path: string, readers: string[]): BundleInfo {
  return {
    path,
    bundle_id: `bnd_${path.replace(/\W/g, "_")}`,
    readers,
  };
}

// As in the older demo (removed 2026-11-18): `menschen` holds only the editor.
const ROLES = new RoleRegistry({
  team: ["agent", "human"],
  menschen: ["human"],
});

const MAP = new BundleMap(
  [
    bundle("bundles/foundation", ["everyone"]),
    bundle("bundles/internal", ["team"]),
    bundle("bundles/personal", ["menschen"]),
    bundle("bundles/typo", ["teem"]),
  ],
  ROLES,
);

describe("readableBundlesFor: the reader circle, per principal", () => {
  it.each([
    ["agent", ["bnd_bundles_foundation", "bnd_bundles_internal"]],
    [
      "human",
      [
        "bnd_bundles_foundation",
        "bnd_bundles_internal",
        "bnd_bundles_personal",
      ],
    ],
    // Until 2026-11-17 an unknown name read nothing: `everyone` meant every
    // *known* principal (agent, human). Since persons exist (ADR 0011),
    // `everyone` means everyone who asks; a name without groups reads
    // exactly what is for `everyone`. Changed on purpose, as announced in
    // the earlier version of this row.
    ["someone-else", ["bnd_bundles_foundation"]],
  ])("%s reads %j", (principal, expected) => {
    expect(readableBundlesFor(MAP, principal).ids).toEqual(expected);
  });

  it("an undeclared group locks everyone out instead of letting them in", () => {
    // `teem` is a typo for `team`: the bundle is readable by nobody.
    for (const p of ["agent", "human"]) {
      expect(readableBundlesFor(MAP, p).ids).not.toContain("bnd_bundles_typo");
    }
  });

  it("files outside every bundle: readable in a tree without bundles, never once bundles exist", () => {
    // Both halves together: an unbundled tree stays searchable as before,
    // and a bundled tree does not let unbundled files through.
    expect(readableBundlesFor(new BundleMap([]), "agent").ids).toEqual([""]);
    expect(readableBundlesFor(MAP, "human").ids).not.toContain("");
  });

  it("uses the stable id, not the path", () => {
    const moved = new BundleMap(
      [
        {
          path: "elsewhere/internal",
          bundle_id: "bnd_bundles_internal",
                readers: ["team"],
        },
      ],
      ROLES,
    );
    expect(readableBundlesFor(moved, "agent").ids).toEqual([
      "bnd_bundles_internal",
    ]);
  });

  it("is frozen, so a caller cannot widen it after the fact", () => {
    const r = readableBundlesFor(MAP, "agent");
    expect(Object.isFrozen(r)).toBe(true);
    expect(Object.isFrozen(r.ids)).toBe(true);
  });
});

describe("a search cannot be written without the readable bundles (type tests)", () => {
  it("compiles only with a value from readableBundlesFor", () => {
    // These lines are checked by `pnpm typecheck`; at run time they do
    // nothing. Each @ts-expect-error fails the typecheck if the line it
    // guards ever compiles.
    const check = (index: IndexPort): void => {
      // @ts-expect-error — `bundles` is required: no default, no "all".
      void index.query("x", {});
      // @ts-expect-error — a plain list of ids is not a ReadableBundles.
      void index.query("x", { bundles: ["bnd_a"] });
      // @ts-expect-error — nor an object of the right shape made by hand.
      void index.query("x", { bundles: { ids: ["bnd_a"] } });
      const ok: QueryOptions = { bundles: readableBundlesFor(MAP, "agent") };
      void index.query("x", ok);
    };
    void check;
    const typed: ReadableBundles = readableBundlesFor(MAP, "agent");
    expect(typed.ids.length).toBeGreaterThan(0);
  });
});

describe("persons (ADR 0011): the reader circle by a person's groups", () => {
  const person = (id: string, groups: string[]): Person => ({
    id,
    name: id,
    groups,
  });

  it("without sign-in, the actor as a person reads exactly what it read by membership", () => {
    // The two halves together: the same lists as the it.each above, so the
    // move from membership to a person's groups changed nothing for the
    // actors.
    expect(personForActor("agent", ROLES).groups).toEqual(["everyone", "team"]);
    expect(readableBundlesFor(MAP, personForActor("human", ROLES)).ids).toEqual(
      readableBundlesFor(MAP, "human").ids,
    );
  });

  it.each([
    ["in team", ["team"], ["bnd_bundles_foundation", "bnd_bundles_internal"]],
    [
      "in team and menschen",
      ["team", "menschen"],
      [
        "bnd_bundles_foundation",
        "bnd_bundles_internal",
        "bnd_bundles_personal",
      ],
    ],
    // `everyone` is not among anyone's groups from the IdP; it counts anyway.
    ["in no group", [], ["bnd_bundles_foundation"]],
    // A group the manifests do not name opens nothing.
    ["in an unrelated group", ["projekt-x"], ["bnd_bundles_foundation"]],
  ])("a person %s reads %j", (_label, groups, expected) => {
    expect(readableBundlesFor(MAP, person("p", groups)).ids).toEqual(expected);
  });

  it("does not ask schema/roles.md who is in a group: the token says it", () => {
    // `menschen` lists only `human` in roles.md; a signed-in person who names
    // the group reads `personal` all the same.
    expect(
      readableBundlesFor(MAP, person("andrea", ["menschen"])).ids,
    ).toContain("bnd_bundles_personal");
  });
});

// Until 2026-11-18 this block checked inclusions through
// `assertInclusionsLegal`. Inclusions are retired (ADR 0017); the comparison
// by group name it relied on (`covers`) stays, for the repository scope
// warning, and is asserted directly here.
describe("reader circles compared by group name, with sign-in (ADR 0011, point 9)", () => {
  // With sign-in, schema/roles.md declares the groups without members: the
  // identity provider knows who is in them, taflux does not.
  const SIGNED_IN = new RoleRegistry({
    "projekt-c": [],
    "projekt-d": [],
  });
  const readers: Record<string, string[]> = {
    a: ["projekt-c"],
    b: ["projekt-d", "projekt-c"],
    c: ["projekt-d"],
    open: ["everyone"],
  };
  const of = (ns: string): string[] => readers[ns] ?? [];

  it("a circle covers another when it names every group of it, or everyone", () => {
    expect(SIGNED_IN.covers(of("b"), of("a"))).toBe(true);
    expect(SIGNED_IN.covers(of("open"), of("a"))).toBe(true);
  });

  it("refuses a target that leaves a reader group out, although nobody's members are known", () => {
    // Before 2026-11-17, `covers` compared members only: groups without
    // members expanded to nobody, and this inclusion passed. Every check
    // built on `covers` would have let everything through with sign-in.
    expect(SIGNED_IN.covers(of("c"), of("a"))).toBe(false);
    expect(SIGNED_IN.covers(["projekt-d"], ["projekt-c"])).toBe(false);
    expect(SIGNED_IN.uncovered(["projekt-d"], ["projekt-c"])).toEqual([
      "projekt-c",
    ]);
  });

  it("without sign-in, groups with members still compare by members", () => {
    // The useful half: `menschen` (human) lies within `team` (agent, human),
    // though the names differ — as before.
    expect(ROLES.covers(["team"], ["menschen"])).toBe(true);
    expect(ROLES.covers(["menschen"], ["team"])).toBe(false);
    expect(ROLES.covers(["team"], ["everyone"])).toBe(true);
  });
});
