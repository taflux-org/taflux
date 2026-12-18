import { describe, expect, it } from "vitest";
import {
  assertDomainVocabulary,
  assertOkfIndexConformance,
  assertOkfMinimum,
  assertSectionTypes,
  type BundleInfo,
  BundleMap,
  bundleScopeOf,
  collectOutgoingReferences,
  type Edge,
  EVERYONE,
  formatRef,
  formatTo,
  generateBundleIndex,
  isBundleAddress,
  notesOfBundle,
  PLACEHOLDER_TYPE,
  parseDocument,
  parseRef,
  parseReferrerRegister,
  parseVocabulary,
  refOfEdge,
  serializeReferrerRegister,
} from "../src/index.js";
import { sec } from "./helpers.js";

function ns(path: string, id: string, extra: Partial<BundleInfo> = {}): BundleInfo {
  return { path, bundle_id: id, readers: [EVERYONE], ...extra };
}

// Was: "the id is the identity, the path is a hint" — an edge stored
// `target` plus a `target_path` hint that a resolver repaired after moves.
// Now no path is stored at all (E7: the path is where the file is, not a
// second fact about it); the identity alone is written.
describe("addressing: the id is the identity, no path is stored", () => {
  it("writes the bundle-id form across files and the bare id within one", () => {
    expect(
      formatTo(
        {
          bundleId: "bnd_7f3a91",
          file: "bundles/alpha/styleguide.md",
          sectionId: "sec-b1e8d4",
        },
        "bundles/beta/x.md",
      ),
    ).toBe("taflux://bnd_7f3a91/sec-b1e8d4");
    expect(
      formatTo(
        {
          bundleId: "bnd_7f3a91",
          file: "bundles/alpha/styleguide.md",
          sectionId: "sec-b1e8d4",
        },
        "bundles/alpha/styleguide.md",
      ),
    ).toBe("sec-b1e8d4");
  });

  it("refuses a cross-file target without a bundle id rather than storing a path", () => {
    expect(() => formatTo({ file: "loose/x.md", sectionId: "sec-b1e8d4" }, "a.md")).toThrow(/bundle id/);
  });

  it("parses a stored edge back into a reference", () => {
    const e: Edge = {
      type: "see_also",
      to: "taflux://bnd_7f3a91/sec-b1e8d4",
      state: "confirmed",
    };
    expect(refOfEdge(e, "internal/x.md")).toEqual({
      bundleId: "bnd_7f3a91",
      file: "",
      sectionId: "sec-b1e8d4",
    });
    expect(refOfEdge({ type: "see_also", to: "sec-b1e8d4", state: "confirmed" }, "internal/x.md")).toEqual({
      file: "internal/x.md",
      sectionId: "sec-b1e8d4",
    });
  });

  it("still reads the path form as tool input, from the repository root", () => {
    const ref = parseRef("internal/auth.md#sec-b1e8d4", "self.md");
    expect(ref).toEqual({ file: "internal/auth.md", sectionId: "sec-b1e8d4" });
    expect(formatRef(ref!)).toBe("internal/auth.md#sec-b1e8d4");
    expect(isBundleAddress("internal/auth.md#sec-b1e8d4")).toBe(false);
  });

  it("resolves a bare #sec against the file it is written in", () => {
    expect(parseRef("#sec-b1e8d4", "internal/auth.md")).toEqual({
      file: "internal/auth.md",
      sectionId: "sec-b1e8d4",
    });
  });

  it("rejects a target that is not a reference at all", () => {
    expect(parseRef("just some text", "a.md")).toBeNull();
    expect(parseRef("bnd_7f3a91:not-a-section", "a.md")).toBeNull();
  });

  it("the address survives a move: nothing stored names the path", () => {
    const before = formatTo({ bundleId: "bnd_7f3a91", file: "old/place.md", sectionId: "sec-b1e8d4" }, "x.md");
    const after = formatTo({ bundleId: "bnd_7f3a91", file: "new/place.md", sectionId: "sec-b1e8d4" }, "x.md");
    expect(after).toBe(before);
  });
});

describe("OKF conformance: index files (§8, §11.3, §12)", () => {
  const map = new BundleMap([ns("", "bnd_000001"), ns("bundles/alpha", "bnd_000004")]);

  it("permits okf_version in a bundle-root index.md", () => {
    const doc = parseDocument(`---\nokf_version: "0.3"\n---\n\n# Notes\n`);
    expect(() => assertOkfIndexConformance("index.md", doc, map)).not.toThrow();
    // A bundle root need not be the top of the tree: §3 lists "a subdirectory
    // within a larger repository" as a distribution form.
    expect(() => assertOkfIndexConformance("bundles/alpha/index.md", doc, map)).not.toThrow();
  });

  it("permits the bundle metadata of OKF v0.3 §8.1 and extension keys (ADR 0096)", () => {
    // A bundle written by another OKF producer describes itself this way;
    // refusing it would refuse a conformant bundle.
    const doc = parseDocument(
      `---\nokf_version: "0.3"\ntitle: Acme finance\ndescription: Revenue and profit.\n` +
        `license: CC-BY-4.0\nx-acme-owner: team:finance\n---\n\n# Notes\n`,
    );
    expect(() => assertOkfIndexConformance("index.md", doc, map)).not.toThrow();
  });

  it("refuses any other key — §8.1 names the keys a bundle root may carry", () => {
    // `type: index` parses, and the file looks fine. It is simply not
    // conformant any more, which is the kind of breakage nobody notices until
    // a foreign consumer rejects the bundle.
    const doc = parseDocument(`---\nokf_version: "0.3"\ntype: index\ngenerated_by: taflux\n---\n\n# Notes\n`);
    expect(() => assertOkfIndexConformance("index.md", doc, map)).toThrow(
      /and nothing else; "index.md" also carries `type`, `generated_by`/,
    );
  });

  it("refuses frontmatter in an ordinary subdirectory index.md", () => {
    const doc = parseDocument(`---\nokf_version: "0.3"\n---\n\n# Something\n`);
    expect(() => assertOkfIndexConformance("bundles/alpha/metrics/index.md", doc, map)).toThrow(
      /only do so at a BUNDLE ROOT/,
    );
  });

  it("leaves a frontmatter-less index alone anywhere", () => {
    const doc = parseDocument(`# Just a listing\n\n* [a](a.md) - a\n`);
    expect(() => assertOkfIndexConformance("projekte/index.md", doc, map)).not.toThrow();
  });

  it("does not demand `type` on a reserved filename (§9.1 covers non-reserved)", () => {
    const doc = parseDocument(`# Listing\n`);
    expect(() => assertOkfMinimum("index.md", doc)).not.toThrow();
    expect(() => assertOkfMinimum("log.md", doc)).not.toThrow();
    // An ordinary concept still needs one.
    expect(() => assertOkfMinimum("internal/auth.md", doc)).toThrow(/non-empty/);
  });

  it("a bundle's files are simply the files under it", () => {
    // Trivial, and that is the point: bundles do not nest, so there is no inner
    // tree to subtract and no question of which bundle claims what.
    const files = ["bundles/alpha/index.md", "bundles/alpha/metrics/revenue.md", "bundles/beta/index.md"];
    expect(bundleScopeOf("bundles/alpha", files)).toEqual([
      "bundles/alpha/index.md",
      "bundles/alpha/metrics/revenue.md",
    ]);
  });
});

describe("the generated index.md", () => {
  const all = [ns("bundles/alpha", "bnd_7f3a91")];
  const notes = [
    { file: "bundles/alpha/styleguide.md", title: "Alpha styleguide" },
    { file: "bundles/alpha/metrics/revenue.md", title: "Revenue" },
  ];

  it("declares okf_version — and carries no other frontmatter key", () => {
    const out = generateBundleIndex({
      bundle: all[0]!,
      notes,
      allBundles: all,
    });
    expect(out.file).toBe("bundles/alpha/index.md");
    const front = out.markdown.split("---")[1]!;
    expect(front).toContain('okf_version: "0.3"');
    // The bundle id belongs in .taflux.yaml, which is taflux's own file.
    expect(front).not.toContain("bundle_id");
    expect(front).not.toContain("type:");
    expect(front).not.toContain("generated_by");
    expect(front.trim().split("\n")).toHaveLength(1);
  });

  it("claims exactly the files under it — no inner tree to subtract", () => {
    const all = [ns("bundles/alpha", "bnd_7f3a91")];
    const notes = [
      { file: "bundles/alpha/styleguide.md", title: "Alpha styleguide" },
      { file: "bundles/beta/other.md", title: "Elsewhere" },
    ];
    expect(notesOfBundle("bundles/alpha", notes, all).map((n) => n.file)).toEqual(["bundles/alpha/styleguide.md"]);
  });

  it("lists the bundle's notes with links relative to its own root", () => {
    const out = generateBundleIndex({
      bundle: all[0]!,
      notes,
      allBundles: all,
    });
    expect(out.markdown).toContain("(styleguide.md)");
    expect(out.markdown).toContain("(metrics/revenue.md)");
  });

  // No «# Included bundles» list (ADR 0017), not even for a bundle whose
  // manifest still carries the key (it is not read at all).
  it("names no included bundles: inclusions are retired", () => {
    const out = generateBundleIndex({
      bundle: all[0]!,
      notes,
      allBundles: all,
    });
    expect(out.markdown).not.toContain("# Included");
    expect(out.markdown).not.toMatch(/widens the search space/);
  });

  it("is deterministic: same tree in, same bytes out", () => {
    const a = generateBundleIndex({ bundle: all[0]!, notes, allBundles: all });
    const b = generateBundleIndex({
      bundle: all[0]!,
      notes: [...notes].reverse(),
      allBundles: all,
    });
    expect(a.markdown).toBe(b.markdown);
  });
});

describe("the referrer register", () => {
  const map = new BundleMap([ns("bundles/alpha", "bnd_7f3a91"), ns("bundles/rules", "bnd_000009")]);

  const notes = [
    {
      file: "bundles/alpha/styleguide.md",
      state: {
        sections: [
          sec({
            id: "sec-aaa111",
            edges: [
              // leaves the bundle: published
              {
                type: "see_also",
                to: "taflux://bnd_000009/sec-bbb222",
                state: "confirmed",
              },
              // stays inside the bundle: the index answers it
              {
                type: "see_also",
                to: "taflux://bnd_7f3a91/sec-ccc333",
                state: "confirmed",
              },
              // within the file: never leaves it
              { type: "see_also", to: "sec-ddd444", state: "confirmed" },
            ],
          }),
        ],
      },
    },
  ];

  it("publishes only the references that actually leave the bundle", () => {
    const entries = collectOutgoingReferences(
      map.byPath("bundles/alpha")!,
      notes,
      (f) => map.bundlePathOf(f),
      (id) => map.byId(id),
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]!.target).toBe("taflux://bnd_000009/sec-bbb222");
    expect(entries[0]!.from_section).toBe("sec-aaa111");
  });

  it("round-trips through YAML", () => {
    const register = {
      bundle_id: "bnd_7f3a91",
      references: [
        {
          target: "taflux://bnd_000009/sec-bbb222",
          from_section: "sec-aaa111",
          from_file: "bundles/alpha/styleguide.md",
          rel: "see_also",
        },
      ],
    };
    const back = parseReferrerRegister(serializeReferrerRegister(register));
    expect(back).toEqual(register);
  });
});

describe("the placeholder type is tolerated, never curated", () => {
  const vocab = parseVocabulary(
    `---\ntype: schema\nvocabulary:\n  types:\n    - type: guideline\n  tags: []\n  relations: []\n---\n# V\n`,
  );

  it("passes the gate at file level and per section", () => {
    // The write path sets this itself when a caller omits the type. Refusing it
    // froze the note: every later write was rejected, including the re-typing
    // the create response instructs the caller to perform.
    const doc = parseDocument(`---\ntype: ${PLACEHOLDER_TYPE}\ntitle: X\n---\n\n## X {#sec-aaa111}\n\nText.\n`);
    expect(() => assertDomainVocabulary("a.md", doc, vocab)).not.toThrow();
    expect(() =>
      assertSectionTypes(
        "a.md",
        {
          sections: [sec({ id: "sec-aaa111", type: PLACEHOLDER_TYPE })],
        },
        vocab,
      ),
    ).not.toThrow();
  });

  it("still refuses an invented type at both levels", () => {
    // Tolerating the placeholder must not open the door generally.
    const doc = parseDocument(`---\ntype: erfunden\ntitle: X\n---\n\nText.\n`);
    expect(() => assertDomainVocabulary("a.md", doc, vocab)).toThrow(/not in the curated vocabulary/);
    expect(() =>
      assertSectionTypes(
        "a.md",
        {
          sections: [sec({ id: "sec-aaa111", type: "erfunden" })],
        },
        vocab,
      ),
    ).toThrow(/not in the curated vocabulary/);
  });
});
