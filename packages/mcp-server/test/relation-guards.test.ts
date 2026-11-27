import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BundleMap, type IndexPort, type Person } from "@taflux/knowledge-store";

import { connectAs, copyKgiRepo, KGI_ALL } from "./helpers.js";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { scopeAdmits } from "../src/operations/relation-guards.js";
import { proposeStaleness } from "../src/operations/create-section.js";
import type { ReadableBundles } from "@taflux/knowledge-store";

/**
 * Which edges may arise at all (docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-4062a47,
 * Teil D, decided 2026-11-26). Each guard is reached alone, refused **and**
 * admitted in the same test.
 *
 *  - D1: no exception, refinement or replacement between two rules that
 *    each hold only in their own bundle (`scope: local`). Until then only a
 *    contradiction was refused there (ADR 0036).
 *  - D2: an agent proposes only what the person it acts for could confirm
 *    at the edge's owner. Until then a proposal could arise that nobody
 *    could settle.
 *  - D3: the hint after `create_section` names only a section the edge
 *    «supersedes» could point at. Until then it named the most similar one
 *    in any readable bundle.
 */

const personOf = (id: keyof typeof KGI_PEOPLE): Person => ({
  id,
  name: KGI_PEOPLE[id]!.name,
  groups: [...KGI_PEOPLE[id]!.groups],
});

describe("D1: scopeAdmits", () => {
  const map = new BundleMap([
    { path: "a", bundle_id: "bnd_00000a", readers: ["everyone"], scope: "local" },
    { path: "b", bundle_id: "bnd_00000b", readers: ["everyone"], scope: "local" },
    { path: "c", bundle_id: "bnd_00000c", readers: ["everyone"], scope: "shared" },
  ]);
  const at = (file: string) => ({ file });

  it("refuses roles about validity between two local bundles, and admits everything else", () => {
    for (const role of ["exception", "refinement", "supersedes"] as const) {
      expect(scopeAdmits(map, role, at("a/x.md"), at("b/y.md")), role).toBe(false);
      // One of them holds beyond its bundle: the rules meet.
      expect(scopeAdmits(map, role, at("a/x.md"), at("c/y.md")), role).toBe(true);
      // Until 2026-11-27 a section's own scope counted here too (ADR 0036);
      // since ADR 0049, point 2, only the bundle decides (tested from
      // outside in scope-parallel.test.ts).
      // Within one bundle the scope says nothing.
      expect(scopeAdmits(map, role, at("a/x.md"), at("a/y.md")), role).toBe(true);
    }
    // A relation without a role says nothing about validity.
    expect(scopeAdmits(map, undefined, at("a/x.md"), at("b/y.md"))).toBe(true);
  });
});

describe("D3: the hint after create_section skips what the edge could not reach", () => {
  const hit = (file: string, id: string) => ({
    file,
    section_id: id,
    title: id,
    depth: 2,
    summary: "",
    state: { classification: "internal", validity: "current", trust: "unconfirmed" },
    score: 0.99,
  });
  const index = {
    query: async () => ({ hits: [hit("b/y.md", "sec-000001"), hit("c/z.md", "sec-000002")] }),
  } as unknown as IndexPort;
  // The fake index ignores it; sealed on purpose in the library.
  const readable = { ids: ["bnd_00000b", "bnd_00000c"] } as unknown as ReadableBundles;

  it("names the most similar admitted section, and none when none is admitted", async () => {
    const some = await proposeStaleness(index, "a/x.md", "sec-new001", "t", readable, async (file) =>
      file !== "b/y.md",
    );
    expect(some?.candidate_section_id).toBe("sec-000002");
    const none = await proposeStaleness(index, "a/x.md", "sec-new001", "t", readable, async () => false);
    expect(none).toBeUndefined();
  });
});

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & {
    error?: { reason?: string; params?: Record<string, unknown> };
  };
};

describe("D1 and D2 at set_relation", () => {
  let dir: string;
  let root: string;

  async function call(
    actor: "human" | "agent",
    person: Person,
    name: string,
    args: Record<string, unknown>,
  ): Promise<Result> {
    const c = await connectAs(root, actor, { person });
    try {
      return (await c.client.callTool({ name, arguments: args })) as Result;
    } finally {
      await c.close();
    }
  }

  async function note(bundle: string, name: string): Promise<{ file: string; id: string }> {
    const made = await call("human", KGI_ALL, "create_section", {
      file: `${name}.md`,
      target_bundle: bundle,
      note_title: name,
      title: name,
      body: `${name}: Text für den Test.`,
      type: "guideline",
      classification: "internal",
    });
    expect(made.isError, JSON.stringify(made.structuredContent)).toBeFalsy();
    const filed = await call("human", KGI_ALL, "file_note", {
      from: made.structuredContent!["file"],
      to: bundle,
    });
    expect(filed.isError, JSON.stringify(filed.structuredContent)).toBeFalsy();
    return { file: filed.structuredContent!["to"] as string, id: made.structuredContent!["section_id"] as string };
  }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "taflux-rel-guards-"));
    root = join(dir, "repo");
    await copyKgiRepo(root);
  }, 120_000);

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("D1: refuses «verfeinert» between two local projects, and admits it once one holds beyond", async () => {
    for (const bundle of ["projekte/projekt-a", "projekte/projekt-b"]) {
      const r = await call("human", KGI_ALL, "set_bundle_roles", { bundle, scope: "local" });
      expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    }
    const A = await note("projekte/projekt-a", "regel-a");
    const B = await note("projekte/projekt-b", "regel-b");
    const sandra = personOf("sandra.huber");
    const args = { file: A.file, section_id: A.id, rel: "verfeinert", target: `bnd_1c00b1:${B.id}` };
    const refused = await call("human", sandra, "set_relation", args);
    expect(refused.isError).toBe(true);
    expect(refused.structuredContent?.error?.reason).toBe("relation_between_local");
    const shared = await call("human", KGI_ALL, "set_bundle_roles", {
      bundle: "projekte/projekt-b",
      scope: "shared",
    });
    expect(shared.isError, JSON.stringify(shared.structuredContent)).toBeFalsy();
    const admitted = await call("human", sandra, "set_relation", args);
    expect(admitted.isError, JSON.stringify(admitted.structuredContent)).toBeFalsy();
  });

  it("D2: refuses an agent's proposal for a person who may not confirm at the owner, and admits it for one who may", async () => {
    const roles = await call("human", KGI_ALL, "set_bundle_roles", {
      bundle: "grundlagen",
      maintainers: ["geschaeftsleitung", "administration"],
      confirmers: ["geschaeftsleitung"],
    });
    expect(roles.isError, JSON.stringify(roles.structuredContent)).toBeFalsy();
    const G = await note("grundlagen", "grundsatz-g");
    const T = await note("normen", "norm-t");
    const args = { file: G.file, section_id: G.id, rel: "betrifft", target: `bnd_1c0002:${T.id}` };
    const refused = await call("agent", personOf("petra.schmid"), "set_relation", args);
    expect(refused.isError).toBe(true);
    expect(refused.structuredContent?.error?.reason).toBe("relation_unconfirmable");
    const admitted = await call("agent", personOf("martin.graf"), "set_relation", args);
    expect(admitted.isError, JSON.stringify(admitted.structuredContent)).toBeFalsy();
  });
});
