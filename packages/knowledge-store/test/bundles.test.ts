import { describe, it, expect } from "vitest";

import {
  BundleMap,
  RoleRegistry,
  EVERYONE,
  bundlePathOf,
  isWithinPath,
  parseManifest,
  serializeManifest,
  newBundleId,
  isBundleId,
  assertReadersDeclared,
  repoScopeWarnings,
  bundleTreeProblems,
  bundleTreeFindings,
  assertBundleTreeSound,
  repoRootBundleWarning,
  type BundleInfo,
} from "../src/index.js";

function ns(
  path: string,
  bundle_id: string,
  extra: Partial<BundleInfo> = {},
): BundleInfo {
  return { path, bundle_id, readers: [EVERYONE], ...extra };
}

describe("bundles do not nest, and not every folder is one", () => {
  it("a file belongs to the bundle whose directory contains it", () => {
    const bundlePaths = new Set(["bundles/retail", "bundles/wholesale"]);
    // An ordinary folder inside a bundle does not open a new one.
    expect(bundlePathOf("bundles/retail/metrics/revenue.md", bundlePaths)).toBe(
      "bundles/retail",
    );
    expect(bundlePathOf("bundles/wholesale/index.md", bundlePaths)).toBe(
      "bundles/wholesale",
    );
  });

  it("a file in the container directory belongs to no bundle", () => {
    // `bundles/` holds bundles; it is not one. A note there has no home, and
    // the write path refuses it rather than inventing one.
    const bundlePaths = new Set(["bundles/retail"]);
    expect(bundlePathOf("bundles/readme.md", bundlePaths)).toBeNull();
  });

  it("reports no bundle at all for an unmigrated tree", () => {
    expect(bundlePathOf("a/b.md", new Set<string>())).toBeNull();
  });

  it("refuses to place a bundle inside another, or around one", () => {
    const map = new BundleMap([ns("bundles/retail", "bnd_000002")]);
    // Inside: the inner index.md would be a subdirectory index of the outer
    // bundle, which §8 forbids frontmatter on.
    expect(
      map.nestingConflicts("bundles/retail/metrics").map((b) => b.path),
    ).toEqual(["bundles/retail"]);
    // Around: same collision from the other side.
    expect(map.nestingConflicts("bundles").map((b) => b.path)).toEqual([
      "bundles/retail",
    ]);
    // Beside: fine, that is the container layout.
    expect(map.nestingConflicts("bundles/wholesale")).toEqual([]);
  });

  it("isWithinPath does not treat a name prefix as containment", () => {
    expect(isWithinPath("projekte", "projekte/alpha")).toBe(true);
    expect(isWithinPath("projekte", "projekte-alt/alpha")).toBe(false);
  });
});

describe("bundle ids and manifests", () => {
  it("mints opaque ids and never collides with a taken one", () => {
    const id = newBundleId();
    expect(isBundleId(id)).toBe(true);
    expect(id).toMatch(/^bnd_[0-9a-f]{6}$/);
    const taken = new Set([id]);
    expect(newBundleId(taken)).not.toBe(id);
  });

  it("round-trips bundle_id and readers", () => {
    const text = serializeManifest({
      bundle_id: "bnd_7f3a91",
      readers: ["projekt-alpha"],
    });
    const back = parseManifest(text);
    expect(back?.bundle_id).toBe("bnd_7f3a91");
    expect(back?.readers).toEqual(["projekt-alpha"]);
  });

  // Until 2026-11-18 a manifest could declare `includes`, and this test
  // round-tripped it. Inclusions are retired (ADR 0017). A tree written
  // before still carries the key; without this test, reading it again would
  // look like a small, reasonable extension.
  it("a manifest with the retired `includes` loads; the key has no effect and stays as written", () => {
    const old =
      "bundle_id: bnd_7f3a91\nincludes:\n  - shared/rules\nreaders:\n  - projekt-alpha\n";
    const back = parseManifest(old)!;
    expect(back).toEqual({ bundle_id: "bnd_7f3a91", readers: ["projekt-alpha"] });
    expect(Object.keys(back)).not.toContain("includes");
    // A rewrite (new readers) changes the readers and leaves the old key alone.
    const rewritten = serializeManifest(
      { ...back, readers: ["projekt-alpha", "projekt-beta"] },
      old,
    );
    expect(rewritten).toContain("includes:\n  - shared/rules");
    expect(parseManifest(rewritten)!.readers).toEqual([
      "projekt-alpha",
      "projekt-beta",
    ]);
    expect(Object.keys(parseManifest(rewritten)!)).not.toContain("includes");
  });

  it("refuses a manifest without a valid id", () => {
    expect(() => parseManifest("bundle_id: nonsense\n")).toThrow(/bundle_id/);
  });
});

describe("reader circles are declared, never inherited", () => {
  const roles = new RoleRegistry({
    curators: ["human"],
    "projekt-alpha": ["human", "agent"],
  });

  const map = new BundleMap(
    [
      ns("bundles/glossary", "bnd_000001", { readers: [EVERYONE] }),
      ns("bundles/inbox", "bnd_000003", { readers: ["curators"] }),
      ns("bundles/alpha", "bnd_000004", { readers: ["projekt-alpha"] }),
    ],
    roles,
  );

  it("each bundle states its own circle, with nothing above to fall back on", () => {
    expect(map.readersOf("bundles/glossary")).toEqual([EVERYONE]);
    expect(map.readersOf("bundles/inbox")).toEqual(["curators"]);
  });

  it("an unknown bundle is read by nobody, not by everybody", () => {
    expect(map.readersOf("bundles/nope")).toEqual([]);
    expect(map.mayRead("bundles/nope", "human")).toBe(false);
  });

  it("the inbox is narrow, and fail-closed for anyone outside it", () => {
    expect(map.mayRead("bundles/inbox", "human")).toBe(true);
    expect(map.mayRead("bundles/inbox", "agent")).toBe(false);
  });

  it("an undeclared group contains nobody rather than everybody", () => {
    const closed = new BundleMap(
      [ns("bundles/x", "bnd_000001", { readers: ["typo-group"] })],
      roles,
    );
    expect(closed.mayRead("bundles/x", "human")).toBe(false);
  });

  it("refuses an undeclared group, and refuses an empty list", () => {
    expect(() =>
      assertReadersDeclared("bundles/x", ["curatrs"], roles),
    ).toThrow(/not declared/);
    expect(() => assertReadersDeclared("bundles/x", [], roles)).toThrow(
      /has to be given/,
    );
    expect(() =>
      assertReadersDeclared("bundles/x", ["curators"], roles),
    ).not.toThrow();
  });

  it("warns when a narrower bundle shares a repository with a wider one", () => {
    // `readers` is honoured by taflux; it is not a git boundary. Anyone who may
    // clone the repository reads both, history included.
    const warnings = repoScopeWarnings(map.all(), roles);
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings.join("\n")).toMatch(/tool-deep only/);
    expect(warnings.join("\n")).toMatch(/own repository/);
  });

  it("says nothing when every bundle in the repository reads alike", () => {
    const uniform = new BundleMap(
      [
        ns("bundles/a", "bnd_000001", { readers: [EVERYONE] }),
        ns("bundles/b", "bnd_000002", { readers: [EVERYONE] }),
      ],
      roles,
    );
    expect(repoScopeWarnings(uniform.all(), roles)).toEqual([]);
  });
});

// Until 2026-11-18 two blocks stood here: «reach is declared, and permission
// is checked on every edge» (an edge only into an included bundle whose
// readers cover the own; `assertInclusionsLegal`; the search space of one
// bundle) and «precedence: the inclusion edge is the specificity edge»
// (`resolvePrecedence`). Inclusions are retired (ADR 0017). What stays true
// and where it is asserted now:
//  - an edge may cross into any bundle; whoever may not read one end does not
//    see it: gate.test.ts («an edge may point into a bundle with a narrower
//    reader circle») and mcp-server reader-circle-tools.test.ts;
//  - a binding rule makes overruling a person's weighty call:
//    precedence-pairs.test.ts («suggestPrecedence»);
//  - a search reaches exactly the readable bundles: readable-bundles.test.ts.
describe("inclusions are retired: the map knows no reach between bundles", () => {
  it("a BundleMap built from a manifest with `includes` offers nothing that reads it", () => {
    const map = new BundleMap([
      ns("bundles/alpha", "bnd_000004"),
      ns("bundles/rules", "bnd_000002"),
    ]);
    // Asserted structurally: the methods that read inclusions are gone, so a
    // caller cannot bring the rule back by accident.
    for (const gone of [
      "mayReference",
      "includesDirectly",
      "searchSpace",
      "visibleSearchSpace",
      "includeCount",
    ]) {
      expect(gone in map).toBe(false);
    }
  });
});

describe("every knowledge file belongs to exactly one bundle", () => {
  // Checked on whole trees, which may have been cloned, hand-edited or merged.
  const flat = ["bundles/acme", "bundles/guidelines/reisekosten"];

  it("accepts containers nested as deep as they like", () => {
    // Directories without manifest and notes are containers, at any depth, and
    // may hold bundles and containers side by side.
    expect(
      bundleTreeProblems(flat, [
        "bundles/acme/werte.md",
        "bundles/guidelines/reisekosten/spesen.md",
      ]),
    ).toEqual([]);
  });

  it("warns about a manifest in the repository root without refusing writes", () => {
    // A root manifest is not ambiguous, but breaks the OKF layout. It only
    // warns, so older repositories can still be migrated.
    expect(bundleTreeProblems([""], ["werte.md"])).toEqual([]);
    expect(repoRootBundleWarning([""])).toMatch(/container of bundles/);
    expect(repoRootBundleWarning(["bundles/acme"])).toBeNull();
    // The ambiguity does appear as soon as a second bundle is added below it,
    // and then the refusing check has it.
    expect(bundleTreeProblems(["", "bundles/acme"], [])).toHaveLength(1);
  });

  it("refuses a bundle inside a bundle, before any note exists there", () => {
    // Caught even without notes, and blamed on the manifest, not a later note.
    expect(
      bundleTreeProblems(["bundles/acme", "bundles/acme/inner"], []),
    ).toHaveLength(1);
    expect(
      bundleTreeProblems(["bundles/acme", "bundles/acme/inner"], [])[0],
    ).toMatch(/is a bundle inside the bundle at "bundles\/acme"/);
  });

  it("names both failures a file can have, and they are not the same failure", () => {
    // Zero bundles: no reader circle, index or export. Two: the nearest
    // silently wins.
    const orphan = bundleTreeProblems(flat, ["bundles/guidelines/liste.md"]);
    expect(orphan.join(" ")).toMatch(/is in no bundle/);

    const both = bundleTreeProblems(
      ["bundles/acme", "bundles/acme/inner"],
      ["bundles/acme/inner/x.md"],
    );
    expect(both.join(" ")).toMatch(/inside 2 bundles/);
  });

  it("names each finding and its values, in the sentences and order of bundleTreeProblems", () => {
    // `bundleTreeProblems` is derived from the findings. Both halves: the
    // sentences a caller already relies on are unchanged, and each carries an
    // identifier and raw values a client can put into its own language.
    const bundles = ["", "bundles/acme", "bundles/acme/inner"];
    const files = ["bundles/acme/inner/x.md", "loose.md", "bundles/acme/y.md"];
    const findings = bundleTreeFindings(bundles, files);
    expect(findings.map((f) => f.message)).toEqual(
      bundleTreeProblems(bundles, files),
    );
    expect(
      findings.map((f) => ({ reason: f.reason, params: f.params })),
    ).toEqual(
      expect.arrayContaining([
        { reason: "tree_nested", params: { path: "bundles/acme", outer: "" } },
        {
          reason: "tree_nested",
          params: { path: "bundles/acme/inner", outer: "bundles/acme" },
        },
        {
          reason: "tree_several_bundles",
          // Innermost first, as `enclosingDirs` lists them; "" is the root.
          params: {
            file: "bundles/acme/inner/x.md",
            count: 3,
            owners: "bundles/acme/inner\nbundles/acme\n",
          },
        },
      ]),
    );
    expect(findings.map((f) => f.reason)).not.toContain("tree_no_bundle");
    const orphan = bundleTreeFindings(["bundles/acme"], ["loose.md"]);
    expect(orphan).toEqual([
      expect.objectContaining({
        reason: "tree_no_bundle",
        params: { file: "loose.md" },
      }),
    ]);
  });

  it("refuses on the write path what it only reports on the read path", () => {
    // The same computation, two temperaments. A tree somebody inherited broken
    // has to open, or it cannot be repaired; a write into it must not go
    // through, or the breakage spreads.
    expect(() => assertBundleTreeSound(flat, [])).not.toThrow();
    expect(() => assertBundleTreeSound(["", "bundles/acme"], [])).toThrow(
      /bundle inside the bundle/,
    );
  });
});

describe("roles in the manifest (ADR 0014, 2026-11-18)", () => {
  const person = (groups: string[]) => ({ id: "p", name: "P", groups });

  it("reads maintainers, confirmers and four_eyes, and writes them back", () => {
    const m = parseManifest(
      "bundle_id: bnd_1a2b3c\nreaders: [projekt-a, gl]\n" +
        "maintainers: [projekt-a]\nconfirmers: [projekt-a, sicherheit]\n" +
        "four_eyes: true\n",
    )!;
    expect(m.maintainers).toEqual(["projekt-a"]);
    expect(m.confirmers).toEqual(["projekt-a", "sicherheit"]);
    expect(m.four_eyes).toBe(true);
    expect(parseManifest(serializeManifest(m))).toEqual(m);
  });

  it("without maintainers nobody changes; without confirmers the maintainers confirm", () => {
    const none = new BundleMap([
      { path: "a", bundle_id: "bnd_1a2b3c", readers: ["x"] },
    ]);
    expect(none.personHasRole("a", "maintainer", person(["x"]))).toBe(false);
    expect(none.personHasRole("a", "confirmer", person(["x"]))).toBe(false);
    const same = new BundleMap([
      {
        path: "a",
        bundle_id: "bnd_1a2b3c",
        readers: ["x", "y"],
        maintainers: ["x"],
      },
    ]);
    expect(same.personHasRole("a", "maintainer", person(["x"]))).toBe(true);
    expect(same.personHasRole("a", "confirmer", person(["x"]))).toBe(true);
    expect(same.personHasRole("a", "confirmer", person(["y"]))).toBe(false);
  });

  it("confirmers apart from maintainers: each role on its own", () => {
    const map = new BundleMap([
      {
        path: "a",
        bundle_id: "bnd_1a2b3c",
        readers: ["x", "f"],
        maintainers: ["x"],
        confirmers: ["f"],
      },
    ]);
    expect(map.personHasRole("a", "maintainer", person(["f"]))).toBe(false);
    expect(map.personHasRole("a", "confirmer", person(["f"]))).toBe(true);
    expect(map.personHasRole("a", "confirmer", person(["x"]))).toBe(false);
    expect(map.personHasRole("unknown", "maintainer", person(["x"]))).toBe(
      false,
    );
  });
});
