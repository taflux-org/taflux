import { describe, it, expect } from "vitest";
import { BundleMap, contradictionBlocks, contradictionInForce, parseManifest, ruleScopeOf, serializeManifest } from "../src/index.js";

/**
 * Where a rule holds (ADR 0036, 2026-11-23). The value decides whether a
 * contradiction blocks a confirmation, so a typo must be refused, never
 * read as one of the two values, and an unknown side always counts.
 */
describe("scope", () => {
  it("counts a contradiction unless both rules are local and in different bundles", () => {
    const at = (bundleId: string | undefined, scope: "local" | "shared") => ({ bundleId, scope });
    expect(contradictionInForce(at("a", "local"), at("b", "local"))).toBe(false);
    expect(contradictionInForce(at("a", "local"), at("b", "shared"))).toBe(true);
    expect(contradictionInForce(at("a", "shared"), at("b", "local"))).toBe(true);
    // The same bundle: one team, one answer to one question.
    expect(contradictionInForce(at("a", "local"), at("a", "local"))).toBe(true);
    // A side in no bundle is not «another bundle».
    expect(contradictionInForce(at(undefined, "local"), at("b", "local"))).toBe(true);
  });

  // Until 2026-11-27 a section's own value came first (ADR 0036); since
  // ADR 0049, point 2, only the bundle decides. The function takes no
  // section any more; that a file with a section's own value loads and the
  // value has no effect is tested from outside (mcp-server,
  // scope-parallel.test.ts).
  it("takes the bundle's, else shared", () => {
    const map = new BundleMap([
      { path: "a", bundle_id: "bnd_00000a", readers: ["everyone"], scope: "local" },
      { path: "b", bundle_id: "bnd_00000b", readers: ["everyone"] },
    ]);
    expect(ruleScopeOf(map, "a/x.md")).toBe("local");
    expect(ruleScopeOf(map, "b/x.md")).toBe("shared");
    expect(ruleScopeOf(map, "outside.md")).toBe("shared");
  });

  // ADR 0049, point 1: a project's rule (local) blocks no company rule
  // (shared) of another bundle; the project's side stays blocked. Both
  // sides of the rule in one test (docs/arbeitsweise.md#tfx-277dd97).
  it("blocks the local side only, between a local and a shared rule of different bundles", () => {
    const at = (bundleId: string | undefined, scope: "local" | "shared") => ({ bundleId, scope });
    // The company rule is not blocked; the project's is.
    expect(contradictionBlocks(at("firma", "shared"), at("projekt", "local"))).toBe(false);
    expect(contradictionBlocks(at("projekt", "local"), at("firma", "shared"))).toBe(true);
    // Everything else as before: two shared rules block each other ...
    expect(contradictionBlocks(at("a", "shared"), at("b", "shared"))).toBe(true);
    // ... one bundle blocks both, whatever the scope ...
    expect(contradictionBlocks(at("a", "shared"), at("a", "local"))).toBe(true);
    expect(contradictionBlocks(at("a", "local"), at("a", "shared"))).toBe(true);
    // ... two local rules of different bundles block nothing (ADR 0036) ...
    expect(contradictionBlocks(at("a", "local"), at("b", "local"))).toBe(false);
    // ... and an unknown bundle is not «another bundle»: blocks (fail-closed).
    expect(contradictionBlocks(at(undefined, "shared"), at("b", "local"))).toBe(true);
    expect(contradictionBlocks(at("a", "shared"), at(undefined, "local"))).toBe(true);
  });

  it("reads and writes the manifest key; anything but local or shared is refused", () => {
    const m = parseManifest("bundle_id: bnd_00000a\nreaders: [everyone]\nscope: local\n");
    expect(m?.scope).toBe("local");
    expect(serializeManifest({ ...m!, scope: "shared" }, "bundle_id: bnd_00000a\nreaders: [everyone]\nscope: local\n")).toContain("scope: shared");
    expect(parseManifest("bundle_id: bnd_00000a\nreaders: [everyone]\n")?.scope).toBeUndefined();
    expect(() => parseManifest("bundle_id: bnd_00000a\nreaders: [everyone]\nscope: lokal\n")).toThrow(/scope/);
  });
});
