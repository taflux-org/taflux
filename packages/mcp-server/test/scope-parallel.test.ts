import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Person } from "@taflux/knowledge-store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { connectAs, copyKgiRepo, KGI_ALL, seenNow } from "./helpers.js";

/**
 * Where a rule holds (scope) and «both hold, each for itself» (ADR 0036). Two
 * project teams may each have their own binding rule for
 * the same question; that the two disagree is no conflict, and taflux must
 * not make it one that nobody can resolve.
 *
 *  - A: a contradiction between two rules that each hold only in their own
 *    bundle (`scope: local`, different bundles) blocks nothing, and none
 *    can be recorded anew. Once one of them holds beyond its bundle
 *    (`shared`, the default), it blocks again.
 *  - B: resolving a contradiction as `parallel` turns the edge into
 *    «anders_geregelt_in»: both hold, no precedence, nothing blocks. Only
 *    so does such an edge arise.
 */
const ALPHA = "projekte/projekt-a/stand.md";
const ANREISE = "sec-62ed";
const B_FILE = "projekte/projekt-b/fluchtwege.md";
const B_SECTION = "sec-18d2";
const BRAND = "brandschutz/fluchtwege.md";
const LANGE = "sec-99d2";

type RelationRow = {
  section_id: string;
  role?: string;
  in_force?: boolean;
  resolve?: Record<string, unknown>;
  blocks?: boolean;
};
type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & {
    error?: { reason?: string; code?: string; params?: Record<string, unknown> };
  };
};

let dir: string;
let root: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-scope-"));
  root = join(dir, "repo");
  await copyKgiRepo(root);
}, 120_000);

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function call(
  actor: "human" | "agent",
  name: string,
  args: Record<string, unknown>,
  person: Person = KGI_ALL,
): Promise<Result> {
  // An agent works on behalf of the person (ADR 0011), with her reader groups.
  const c = await connectAs(root, actor, { person });
  try {
    return (await c.client.callTool({ name, arguments: args })) as Result;
  } finally {
    await c.close();
  }
}
const reason = (r: Result): string | undefined => r.structuredContent?.error?.reason;
const ok = (r: Result, what: string): void => expect(r.isError, `${what}: ${JSON.stringify(r)}`).toBeFalsy();
/** The kinds of the lines under a section in the result list (find_sections). */
async function listKinds(id: string): Promise<string[]> {
  const r = await call("human", "find_sections", { view: "all", words: [id], fresh: true });
  ok(r, "find_sections");
  const p = (r.structuredContent!.precedence as Record<string, { lines: { kind: string }[] }>)[id];
  return (p?.lines ?? []).map((l) => l.kind);
}
const bundleOf = (p: string) => call("human", "set_bundle_roles", { bundle: p, scope: "local" });

describe("A: a contradiction between two local rules of different bundles is none", () => {
  it("blocks nothing while both are local, and blocks again once one is shared", async () => {
    ok(
      await call("human", "set_relation", {
        file: ALPHA,
        section_id: ANREISE,
        rel: "widerspricht",
        target: `taflux://bnd_1c00b1/${B_SECTION}`,
      }),
      "set",
    );
    ok(await bundleOf("projekte/projekt-a"), "scope a");
    ok(await bundleOf("projekte/projekt-b"), "scope b");

    // Both halves: the confirmation goes through, and the edge stays in
    // the file (nothing is rewritten; it only does not count).
    ok(
      await call("human", "confirm_section", {
        file: ALPHA,
        section_id: ANREISE,
        seen_hash: await seenNow(root, ALPHA, ANREISE),
        seen_classification: "internal",
      }),
      "confirm while local",
    );
    expect(await readFile(join(root, ALPHA), "utf8")).toContain(
      `type: widerspricht, to: taflux://bnd_1c00b1/${B_SECTION}`,
    );
    const rel = await call("human", "list_relations", { file: ALPHA, section_id: ANREISE });
    const edge = (rel.structuredContent!.relations as RelationRow[]).find((r) => r.section_id === B_SECTION)!;
    expect(edge.role).toBe("contradiction");
    expect(edge.in_force).toBe(false);
    // The result list says «ruled differently», not «contradiction open»
    // (ADR 0037).
    expect(await listKinds(ANREISE)).toEqual(["parallel"]);

    // Projekt B's rules hold beyond it again: the contradiction counts.
    ok(await call("human", "set_bundle_roles", { bundle: "projekte/projekt-b", scope: "shared" }), "shared");
    const blocked = await call("human", "confirm_section", {
      file: ALPHA,
      section_id: ANREISE,
      seen_hash: await seenNow(root, ALPHA, ANREISE),
      seen_classification: "internal",
    });
    expect(blocked.isError).toBe(true);
    expect(reason(blocked)).toBe("contradiction_open");
  });

  // Only the bundle decides (ADR 0049, point 2).
  it("refuses to record a new one; once one bundle holds beyond itself it may be recorded", async () => {
    ok(await bundleOf("projekte/projekt-a"), "scope a");
    ok(await bundleOf("projekte/projekt-b"), "scope b");
    const refused = await call("human", "set_relation", {
      file: ALPHA,
      section_id: ANREISE,
      rel: "widerspricht",
      target: `taflux://bnd_1c00b1/${B_SECTION}`,
    });
    expect(refused.isError).toBe(true);
    expect(reason(refused)).toBe("contradiction_between_local");
    expect(await readFile(join(root, ALPHA), "utf8")).not.toContain(`to: taflux://bnd_1c00b1/${B_SECTION}`);
    ok(await call("human", "set_bundle_roles", { bundle: "projekte/projekt-a", scope: "shared" }), "a shared");
    ok(
      await call("human", "set_relation", {
        file: ALPHA,
        section_id: ANREISE,
        rel: "widerspricht",
        target: `taflux://bnd_1c00b1/${B_SECTION}`,
      }),
      "set after",
    );
  });

  // Block 4, point 1: resolve_contradiction writes no exception and no
  // replacement between two such rules, and list_relations offers
  // neither. Both sides in one test
  // (docs/arbeitsweise.md#tfx-277dd97): refused while both are local,
  // allowed once one holds beyond its bundle.
  it("cannot be resolved as an exception or a replacement while both are local", async () => {
    // Recorded while both are shared, then both
    // bundles become local.
    ok(
      await call("human", "set_relation", {
        file: ALPHA,
        section_id: ANREISE,
        rel: "widerspricht",
        target: `taflux://bnd_1c00b1/${B_SECTION}`,
      }),
      "set",
    );
    ok(await bundleOf("projekte/projekt-a"), "scope a");
    ok(await bundleOf("projekte/projekt-b"), "scope b");
    const before = await readFile(join(root, ALPHA), "utf8");
    const flags = async (): Promise<Record<string, unknown>> => {
      const rel = await call("human", "list_relations", { file: ALPHA, section_id: ANREISE });
      ok(rel, "list_relations");
      return (rel.structuredContent!.relations as RelationRow[]).find((r) => r.section_id === B_SECTION)!.resolve!;
    };
    expect(await flags()).toMatchObject({
      exception_this_wins: false,
      exception_other_wins: false,
      supersede_this_wins: false,
      supersede_other_wins: false,
    });
    for (const [outcome, winner] of [
      ["exception", "this"],
      ["exception", "other"],
      ["supersede", "this"],
      ["supersede", "other"],
    ] as const) {
      const r = await call("human", "resolve_contradiction", {
        file: ALPHA,
        section_id: ANREISE,
        other: `${B_FILE}#${B_SECTION}`,
        outcome,
        winner,
      });
      expect(r.isError, `${outcome} ${winner}`).toBe(true);
      expect(reason(r)).toBe("resolve_between_local");
      expect(r.structuredContent?.error?.params?.other).toBe(`${B_FILE}#${B_SECTION}`);
    }
    // Nothing written: the contradiction stays as it was.
    expect(await readFile(join(root, ALPHA), "utf8")).toBe(before);

    // Projekt B's rules hold beyond it again: both outcomes are offered
    // and an exception is written.
    ok(await call("human", "set_bundle_roles", { bundle: "projekte/projekt-b", scope: "shared" }), "shared");
    expect(await flags()).toMatchObject({
      exception_this_wins: true,
      exception_other_wins: true,
      supersede_this_wins: true,
      supersede_other_wins: true,
    });
    ok(
      await call("human", "resolve_contradiction", {
        file: ALPHA,
        section_id: ANREISE,
        other: `${B_FILE}#${B_SECTION}`,
        outcome: "exception",
        winner: "this",
      }),
      "exception after shared",
    );
    const after = await readFile(join(root, ALPHA), "utf8");
    expect(after).toContain(`type: ausnahme_von, to: taflux://bnd_1c00b1/${B_SECTION}`);
    expect(after).not.toContain(`type: widerspricht, to: taflux://bnd_1c00b1/${B_SECTION}`);
  });

  // ADR 0049, point 2: where a rule holds is set at its bundle
  // only. Tested the other way round (docs/arbeitsweise.md#tfx-277dd97):
  // set_section_state refuses `scope` for a person and an agent alike (until
  // then a person could set it, an agent not: `scope_human_only`); and a
  // file that still carries a section's own scope loads, and the value has
  // no effect.
  it("a section's own scope is no longer taken, and one already in a file has no effect", async () => {
    for (const actor of ["human", "agent"] as const) {
      const r = await call(actor, "set_section_state", { file: ALPHA, section_id: ANREISE, patch: { scope: "local" } });
      expect(r.isError, actor).toBe(true);
    }
    expect(await readFile(join(root, ALPHA), "utf8")).not.toContain("scope: local");

    // Projekt B local; Projekt A's section says «local» of its own in its
    // file, its bundle says nothing (shared).
    ok(await bundleOf("projekte/projekt-b"), "scope b");
    const text = await readFile(join(root, ALPHA), "utf8");
    const withOwn = text.replace("- { id: sec-62ed,", "- { id: sec-62ed, scope: local,");
    expect(withOwn).not.toBe(text);
    await writeFile(join(root, ALPHA), withOwn);
    execFileSync("git", ["-C", root, "commit", "-qam", "section scope"], {
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@taflux.test",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@taflux.test",
      },
    });
    const read = await call("human", "read_note", { file: ALPHA });
    ok(read, "read_note");
    const sec = (read.structuredContent!.sections as { id: string; derived: { scope: string } }[]).find(
      (x) => x.id === ANREISE,
    )!;
    expect(sec.derived.scope).toBe("shared");
    // The bundle's scope counts: shared against local, so the
    // contradiction may be recorded.
    ok(
      await call("human", "set_relation", {
        file: ALPHA,
        section_id: ANREISE,
        rel: "widerspricht",
        target: `taflux://bnd_1c00b1/${B_SECTION}`,
      }),
      "set",
    );
  });

  // ADR 0049, point 1: a contradiction between a rule that
  // holds beyond its bundle (Brandschutz, shared) and one of another bundle
  // that holds only there (Projekt B, local) blocks only the local one.
  // Thomas Wyss, who cannot read Projekt B, can confirm the rule.
  // Both sides in one test (docs/arbeitsweise.md#tfx-277dd97).
  it("between a shared and a local rule of different bundles, blocks only the local one", async () => {
    const thomas: Person = {
      id: "thomas.wyss",
      name: KGI_PEOPLE["thomas.wyss"]!.name,
      groups: [...KGI_PEOPLE["thomas.wyss"]!.groups],
    };
    ok(await bundleOf("projekte/projekt-b"), "scope b");

    // The rule (shared) can be confirmed; the project's rule (local) not.
    ok(
      await call(
        "human",
        "confirm_section",
        {
          file: BRAND,
          section_id: LANGE,
          seen_hash: await seenNow(root, BRAND, LANGE),
          seen_classification: "internal",
        },
        thomas,
      ),
      "confirm the rule",
    );
    const project = await call("human", "confirm_section", {
      file: B_FILE,
      section_id: B_SECTION,
      seen_hash: await seenNow(root, B_FILE, B_SECTION),
      seen_classification: "internal",
    });
    expect(project.isError).toBe(true);
    expect(reason(project)).toBe("contradiction_open");

    // What the result list says at each end.
    expect(await listKinds(LANGE)).toEqual(["contradicted_locally"]);
    expect(await listKinds(B_SECTION)).toEqual(["contradicts"]);
    // list_relations: at the rule it blocks nothing, at the project it does.
    const at = async (file: string, id: string, far: string) => {
      const r = await call("human", "list_relations", { file, section_id: id });
      ok(r, "list_relations");
      return (r.structuredContent!.relations as RelationRow[]).find((x) => x.section_id === far)!;
    };
    expect((await at(BRAND, LANGE, B_SECTION)).blocks).toBe(false);
    expect((await at(B_FILE, B_SECTION, LANGE)).blocks).toBeUndefined();
    // Someone who cannot read Projekt B is told only how many, and which kind.
    const read = await call("human", "read_note", { file: BRAND, precedence_hidden: true }, thomas);
    ok(read, "read_note");
    expect((read.structuredContent!.precedence_hidden as Record<string, unknown>)[LANGE]).toEqual([
      { kind: "contradicted_locally", count: 1 },
    ]);

    // Projekt B holds beyond itself again: the rule is blocked again.
    ok(await call("human", "set_bundle_roles", { bundle: "projekte/projekt-b", scope: "shared" }), "b shared");
    const again = await call(
      "human",
      "confirm_section",
      { file: BRAND, section_id: LANGE, seen_hash: await seenNow(root, BRAND, LANGE), seen_classification: "internal" },
      thomas,
    );
    expect(reason(again)).toBe("contradiction_open_hidden");
  });
});

describe("B: resolved as «both hold, each for itself»", () => {
  it("turns the edge into anders_geregelt_in, and the confirmation is no longer blocked", async () => {
    const thomas: Person = {
      id: "thomas.wyss",
      name: KGI_PEOPLE["thomas.wyss"]!.name,
      groups: [...KGI_PEOPLE["thomas.wyss"]!.groups],
    };
    // Before: blocked by the contradiction from Projekt B (the demo's).
    const before = await call(
      "human",
      "confirm_section",
      { file: BRAND, section_id: LANGE, seen_hash: await seenNow(root, BRAND, LANGE), seen_classification: "internal" },
      thomas,
    );
    expect(reason(before)).toBe("contradiction_open_hidden");

    const resolved = await call("human", "resolve_contradiction", {
      file: B_FILE,
      section_id: B_SECTION,
      other: `${BRAND}#${LANGE}`,
      outcome: "parallel",
      note: "Projekt B: Sprinkler; gilt nur dort.",
    });
    ok(resolved, "resolve");
    const text = await readFile(join(root, B_FILE), "utf8");
    expect(text).toContain("type: anders_geregelt_in");
    expect(text).not.toContain(`type: widerspricht, to: taflux://bnd_1c0004/${LANGE}`);

    ok(
      await call(
        "human",
        "confirm_section",
        {
          file: BRAND,
          section_id: LANGE,
          seen_hash: await seenNow(root, BRAND, LANGE),
          seen_classification: "internal",
        },
        thomas,
      ),
      "confirm after",
    );
    // The result list names the edge at both ends as «ruled differently».
    expect(await listKinds(B_SECTION)).toEqual(["parallel"]);
  });

  it("arises only from resolving: set directly, it is refused", async () => {
    const r = await call("human", "set_relation", {
      file: ALPHA,
      section_id: ANREISE,
      rel: "anders_geregelt_in",
      target: `taflux://bnd_1c00b1/${B_SECTION}`,
    });
    expect(r.isError).toBe(true);
    expect(reason(r)).toBe("parallel_by_resolving");
  });

  it("is not an agent's to decide: the tool is not offered to one", async () => {
    const c = await connectAs(root, "agent", { person: KGI_ALL });
    try {
      const names = (await c.client.listTools()).tools.map((t) => t.name);
      expect(names).not.toContain("resolve_contradiction");
      expect(names).toContain("set_relation");
    } finally {
      await c.close();
    }
  });
});
