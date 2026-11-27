import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BundleInfo, Person } from "@taflux/knowledge-store";

import { connectAs, copyKgiRepo } from "./helpers.js";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { whoMayResolve } from "../src/operations/open-contradictions.js";

/**
 * Where a contradiction with a section the asker may not read is said
 * (ADR 0037, decided 2026-11-23):
 *
 *  - not in the result list any more (`find_sections` counts nothing);
 *  - in the open note (`note_context`): which sections it blocks, and the
 *    admin groups to ask, nothing of the other end;
 *  - to the admin (`list_open_contradictions`): per pair of bundles, who
 *    may resolve, and where nobody may, what would let a group.
 *
 * The demo's case, as in contradiction-hidden.test.ts: «Länge der
 * Fluchtwege» (brandschutz, everyone reads it) against «Fluchtweglänge im
 * 2. UG» (Projekt B, only projekt-b reads it).
 */
const FILE = "brandschutz/fluchtwege.md";
const SECTION = "sec-99d274";
const SECRETS = ["Fluchtweglänge im 2. UG", "projekte/projekt-b", "sec-18d2af", "Sprinkler im 2. UG"];

const personOf = (id: keyof typeof KGI_PEOPLE): Person => ({
  id,
  name: KGI_PEOPLE[id]!.name,
  groups: [...KGI_PEOPLE[id]!.groups],
});

let dir: string;
let root: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-contra-visible-"));
  root = join(dir, "repo");
  await copyKgiRepo(root);
}, 120_000);

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

type Result = {
  isError?: boolean;
  content?: unknown;
  structuredContent?: Record<string, unknown> & {
    error?: { reason?: string };
  };
};

async function as(
  person: Person,
  name: string,
  args: Record<string, unknown>,
  actor: "human" | "agent" = "human",
): Promise<Result> {
  const c = await connectAs(root, actor, { person });
  try {
    return (await c.client.callTool({ name, arguments: args })) as Result;
  } finally {
    await c.close();
  }
}

describe("the open note says it, the list does not", () => {
  it("note_context names the blocked section and the admin groups, nothing of the other end", async () => {
    const r = await as(personOf("thomas.wyss"), "note_context", { file: FILE });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent?.["contradicted_hidden"]).toEqual([SECTION]);
    expect(r.structuredContent?.["admin_groups"]).toEqual(["administration"]);
    const said = JSON.stringify(r);
    for (const s of SECRETS) expect(said, s).not.toContain(s);
  });

  it("is quiet for someone who reads both ends: the contradiction is named there", async () => {
    const both: Person = {
      id: "test.sicherheit-b",
      name: "Test Sicherheit B",
      groups: ["sicherheit", "projekt-b"],
    };
    const r = await as(both, "note_context", { file: FILE });
    expect(r.structuredContent?.["contradicted_hidden"]).toBeUndefined();
    expect(r.structuredContent?.["admin_groups"]).toBeUndefined();
    expect(r.structuredContent?.["contradicted"]).toContain(SECTION);
  });

  it("find_sections counts no edge to an unreadable section any more", async () => {
    const r = await as(personOf("thomas.wyss"), "find_sections", {
      view: "all",
      words: ["fluchtwege"],
    });
    expect(r.isError).toBeFalsy();
    const precedence = (r.structuredContent?.["precedence"] ?? {}) as Record<string, unknown>;
    for (const p of Object.values(precedence)) {
      expect(p).not.toHaveProperty("hidden");
    }
    const said = JSON.stringify(r);
    for (const s of SECRETS) expect(said, s).not.toContain(s);
  });
});

describe("list_open_contradictions, the admin's list", () => {
  type Pair = {
    bundles: string[];
    count: number;
    resolvers: string[];
    hints?: { group: string; bundle: string; missing: string[] }[];
    scope_local_possible?: true;
    items: { a: Record<string, unknown>; b: Record<string, unknown> }[];
  };

  it("names the pair nobody can resolve, with what would let a group, and only readable ends", async () => {
    const r = await as(personOf("petra.schmid"), "list_open_contradictions", {});
    expect(r.isError).toBeFalsy();
    const pairs = r.structuredContent?.["pairs"] as Pair[];
    const pair = pairs.find(
      (p) => p.bundles.join("|") === "brandschutz|projekte/projekt-b",
    )!;
    expect(pair).toBeDefined();
    expect(pair.count).toBeGreaterThanOrEqual(1);
    expect(pair.resolvers).toEqual([]);
    expect(pair.hints).toEqual([
      { group: "projekt-b", bundle: "brandschutz", missing: ["maintainer", "confirmer"] },
      {
        group: "sicherheit",
        bundle: "projekte/projekt-b",
        missing: ["reader", "maintainer", "confirmer"],
      },
    ]);
    expect(pair.scope_local_possible).toBe(true);
    // Petra (administration) reads brandschutz, not Projekt B: of that end
    // only the bundle's path, which she sees in «Roles per bundle» anyway.
    const said = JSON.stringify(pair.items);
    expect(said).toContain(SECTION);
    for (const s of ["Fluchtweglänge im 2. UG", "sec-18d2af", "Sprinkler im 2. UG"]) {
      expect(said, s).not.toContain(s);
    }
    // Those nobody can resolve come first.
    expect(pairs[0]!.resolvers).toEqual([]);
  });

  it("is refused to a person who is not an admin", async () => {
    const r = await as(personOf("thomas.wyss"), "list_open_contradictions", {});
    expect(r.isError).toBe(true);
    expect(r.structuredContent?.["pairs"]).toBeUndefined();
  });

  it("is not offered to an agent", async () => {
    const c = await connectAs(root, "agent", { person: personOf("petra.schmid") });
    try {
      const { tools } = await c.client.listTools();
      expect(tools.map((t) => t.name)).not.toContain("list_open_contradictions");
    } finally {
      await c.close();
    }
  });
});

describe("whoMayResolve: groups, not persons", () => {
  const b = (path: string, roles: Partial<BundleInfo>): BundleInfo => ({
    path,
    bundle_id: `bnd_${path}`,
    readers: [],
    maintainers: [],
    confirmers: [],
    ...roles,
  });

  it("a group that reads both and holds both roles in both resolves", () => {
    const a = b("a", { readers: ["everyone"], maintainers: ["g"], confirmers: ["g"] });
    const c = b("c", { readers: ["g"], maintainers: ["g", "h"], confirmers: ["g"] });
    expect(whoMayResolve(a, c)).toEqual({ resolvers: ["g"], hints: [] });
  });

  it("everyone counts for every group", () => {
    const a = b("a", { readers: ["everyone"], maintainers: ["everyone"], confirmers: ["everyone"] });
    const c = b("c", { readers: ["g"], maintainers: ["g"], confirmers: ["g"] });
    expect(whoMayResolve(a, c).resolvers).toEqual(["g"]);
  });

  it("without one: what a group that can on one side lacks on the other", () => {
    const a = b("a", { readers: ["x"], maintainers: ["x"], confirmers: ["x"] });
    const c = b("c", { readers: ["y"], maintainers: ["y"], confirmers: ["y"] });
    expect(whoMayResolve(a, c)).toEqual({
      resolvers: [],
      hints: [
        { group: "x", bundle: "c", missing: ["reader", "maintainer", "confirmer"] },
        { group: "y", bundle: "a", missing: ["reader", "maintainer", "confirmer"] },
      ],
    });
  });

  it("within one bundle: the groups holding both roles there", () => {
    const a = b("a", { readers: ["x", "y"], maintainers: ["x", "y"], confirmers: ["x"] });
    expect(whoMayResolve(a, a).resolvers).toEqual(["x"]);
  });
});
