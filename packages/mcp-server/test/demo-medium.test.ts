import { describe, expect, it, vi } from "vitest";
import { main } from "../src/bin/demo.js";
import { ExcludeBundlesError, excludeBundles } from "../src/demo/exclude.js";
import { LARGE_BUNDLES, largeScenario } from "../src/demo/fixture-large.js";
import { MEDIUM_BUNDLES, mediumGroups, mediumPeople, mediumScenario } from "../src/demo/fixture-medium.js";
import type { Step } from "../src/demo/scenario.js";

/**
 * The medium demo (`--size medium`, demo/fixture-medium.ts), before it is
 * built: building takes minutes. A step that names a section it does not have
 * would only fail then.
 */

const scenario = mediumScenario();
const steps = scenario.steps;
const of = <K extends Step["kind"]>(kind: K) => steps.filter((s): s is Extract<Step, { kind: K }> => s.kind === kind);
const articles = of("articles").flatMap((s) => s.articles);
/** The bundle each section of the firm lies in, by its key. */
const bundleOf = new Map<string, string>();
for (const s of steps) {
  if (s.kind === "note") bundleOf.set(s.key, MEDIUM_BUNDLES.find((p) => s.file.startsWith(`${p}/`)) ?? "none");
  if (s.kind === "section") bundleOf.set(s.key, bundleOf.get(s.note) ?? "none");
}

describe("the medium demo", () => {
  it("has four bundles and the general inbox, about 100 notes and 300 to 500 sections", () => {
    expect(Object.values(scenario.bundles).map((b) => b.path)).toHaveLength(5);
    expect(Object.keys(scenario.scaffold).filter((f) => f.endsWith(".taflux.yaml"))).toHaveLength(5);
    const notes = of("note").length + articles.length;
    expect(notes).toBeGreaterThanOrEqual(90);
    expect(notes).toBeLessThanOrEqual(110);
    const inArticles = articles.reduce((n, a) => n + (a.body.match(/^## /gm)?.length ?? 0), 0);
    const sections = of("note").length + of("section").length + inArticles;
    expect(sections).toBeGreaterThanOrEqual(300);
    expect(sections).toBeLessThanOrEqual(500);
  });

  it("names no section it does not have", () => {
    expect([...bundleOf.values()]).not.toContain("none");
    for (const s of steps) {
      for (const field of ["key", "to", "other", "after"] as const) {
        const key = (s as Record<string, unknown>)[field];
        if (typeof key === "string") expect(bundleOf.has(key), `${s.kind} ${key}`).toBe(true);
      }
      const body = "body" in s ? s.body : "";
      for (const m of body.matchAll(/\{\{\/?([^}]+)\}\}/g)) expect(bundleOf.has(m[1]!.trim()), m[0]).toBe(true);
    }
  });

  it("names every group of its bundles and the administrators, and no other", () => {
    expect(mediumGroups()).toEqual([
      "administration",
      "geschaeftsleitung",
      "redaktion-fachwissen",
      "sicherheit",
      "team-rietli",
      "team-sonnenhalde",
    ]);
    const roles = scenario.scaffold["schema/roles.md"]!;
    expect([...roles.matchAll(/^ {2}([a-z-]+): \[\]$/gm)].map((m) => m[1])).toEqual(mediumGroups());
    expect(scenario.scaffold["schema/repo.md"]).toMatch(/^admins: \[administration\]$/m);
    expect(scenario.scaffold["schema/repo.md"]).toContain("CC BY-SA 4.0");
  });

  // Whoever is missing in the story would be an account nobody needs; whoever
  // acts in it must exist, or the build stops.
  it("names the persons who act in it and the administrator, and no other", () => {
    const acting = new Set(steps.flatMap((s) => ("by" in s && typeof s.by === "string" ? [s.by] : [])));
    expect(Object.keys(mediumPeople()).sort()).toEqual([...new Set([...acting, "petra.schmid"])].sort());
    expect(scenario.people).toEqual(mediumPeople());
  });

  // What it is for (fixture-medium.ts): the checks after an installation.
  it("shows the limits: two teams, confidential sections, an open contradiction across bundles", () => {
    expect(LARGE_BUNDLES.rietli.readers).not.toEqual(LARGE_BUNDLES.sonnenhalde.readers);
    const confidential = [...of("note"), ...of("section")].filter((s) => s.classification === "confidential");
    expect(new Set(confidential.map((s) => bundleOf.get(s.key)))).toEqual(
      new Set(["projekte/rietli", "projekte/sonnenhalde"]),
    );
    const open = of("relate").filter(
      (r) => r.rel === "widerspricht" && !of("resolve").some((x) => x.key === r.key && x.other === r.to),
    );
    expect(open.map((r) => [bundleOf.get(r.key), bundleOf.get(r.to)])).toEqual([["projekte/rietli", "brandschutz"]]);
  });
});

describe("excludeBundles", () => {
  const large = largeScenario();
  const without = Object.values(LARGE_BUNDLES)
    .map((b) => b.path)
    .filter((p) => !MEDIUM_BUNDLES.includes(p));

  it("drops an edge to a missing bundle only when asked to; otherwise it refuses", () => {
    expect(() => excludeBundles(large, without)).toThrow(ExcludeBundlesError);
    expect(() => excludeBundles(large, without, { dropTies: true })).not.toThrow();
  });

  it("a text that links to a missing bundle stops the build in both cases", () => {
    const note = large.steps.find((s) => s.kind === "note" && s.file.startsWith("brandschutz/"));
    if (note?.kind !== "note") throw new Error("no note in brandschutz");
    const gone = large.steps.find((s) => s.kind === "note" && s.file.startsWith("normen/"));
    if (gone?.kind !== "note") throw new Error("no note in normen");
    const linked = {
      ...large,
      steps: large.steps.map((s) => (s === note ? { ...note, body: `${note.body} {{${gone.key}}}` } : s)),
    };
    expect(() => excludeBundles(linked, without, { dropTies: true })).toThrow(/its text links to/);
  });
});

describe("taflux demo init --size", () => {
  it("refuses an unknown size, names the known ones and writes nothing", async () => {
    const out = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    try {
      expect(await main(["init", "never-written", "--size", "tiny"])).toBe(2);
      expect(out).toHaveBeenCalledWith('unknown size "tiny"; known: small, medium, large\n');
    } finally {
      out.mockRestore();
    }
  });
});
