import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { ReadableBundles } from "@taflux/knowledge-store";
import { BundleMap, type IndexPort, type Person } from "@taflux/knowledge-store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { operationalNoticesFor, readOperationalNotices } from "../src/operational-notices.js";
import { proposeStaleness } from "../src/operations/create-section.js";
import { assertScopeAdmits, scopeAdmits } from "../src/operations/relation-guards.js";
import { connectAs, copyKgiRepo, KGI_ALL } from "./helpers.js";

const run = promisify(execFile);

/**
 * Which edges may arise at all (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-4062a47,
 * Teil D; ADR 0086). Each guard is reached alone, refused **and**
 * admitted in the same test.
 *
 *  - D1: between two sections in two bundles that each hold only for
 *    themselves (`scope: local`), only the type with the role `related`
 *    (ADR 0086). Before, every type without a role was admitted there
 *    too; «beruht_auf» or «gilt_nur_mit» across that border claimed the
 *    other text counted here (ADR 0086, Considered Options).
 *  - D2: an agent proposes only what the person it acts for could confirm
 *    at the edge's owner.
 *  - D3: the hint after `create_section` names only a section the edge
 *    «supersedes» could point at.
 */

const personOf = (id: keyof typeof KGI_PEOPLE): Person => ({
  id,
  name: KGI_PEOPLE[id]!.name,
  groups: [...KGI_PEOPLE[id]!.groups],
});

describe("D1: scopeAdmits (ADR 0086)", () => {
  const map = new BundleMap([
    { path: "a", bundle_id: "bnd_00000a", readers: ["everyone"], scope: "local" },
    { path: "b", bundle_id: "bnd_00000b", readers: ["everyone"], scope: "local" },
    { path: "c", bundle_id: "bnd_00000c", readers: ["everyone"], scope: "shared" },
  ]);
  const at = (file: string) => ({ file });

  it("between two local bundles only `related`; within one bundle and where one side is shared, everything", () => {
    for (const role of ["exception", "refinement", "supersedes", "contradiction", "parallel", undefined] as const) {
      expect(scopeAdmits(map, role, at("a/x.md"), at("b/y.md")), String(role)).toBe(false);
      // One of them holds beyond its bundle: the rules meet.
      expect(scopeAdmits(map, role, at("a/x.md"), at("c/y.md")), String(role)).toBe(true);
      // Only the bundle decides (ADR 0049, point 2; tested from outside in
      // scope-parallel.test.ts).
      // Within one bundle the scope says nothing.
      expect(scopeAdmits(map, role, at("a/x.md"), at("a/y.md")), String(role)).toBe(true);
    }
    // «betrifft»: the two texts deal with the same thing, nothing more.
    expect(scopeAdmits(map, "related", at("a/x.md"), at("b/y.md"))).toBe(true);
  });

  it("names the type to use instead; without a term with the role `related` it says what is missing (fail-closed)", () => {
    const owner = { file: "a/x.md", sectionId: "sec-000001" };
    const target = { file: "b/y.md", sectionId: "sec-000002" };
    const reasonOf = (related: string | undefined): unknown => {
      try {
        assertScopeAdmits(map, "beruht_auf", undefined, owner, target, related);
      } catch (err) {
        return (err as { detail?: { reason?: string; params?: Record<string, string> } }).detail;
      }
      return undefined;
    };
    expect(reasonOf("betrifft")).toEqual({
      reason: "relation_between_local",
      params: { rel: "beruht_auf", other: "b/y.md#sec-000002", related: "betrifft" },
    });
    expect(reasonOf(undefined)).toEqual({
      reason: "relation_related_missing",
      params: { other: "b/y.md#sec-000002" },
    });
    // The useful side: the related term passes, with or without a name for it.
    expect(() => assertScopeAdmits(map, "betrifft", "related", owner, target, "betrifft")).not.toThrow();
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
    const some = await proposeStaleness(
      index,
      "a/x.md",
      "sec-new001",
      "t",
      readable,
      async (file) => file !== "b/y.md",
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
      from: made.structuredContent!.file,
      to: bundle,
    });
    expect(filed.isError, JSON.stringify(filed.structuredContent)).toBeFalsy();
    return { file: filed.structuredContent!.to as string, id: made.structuredContent!.section_id as string };
  }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "taflux-rel-guards-"));
    root = join(dir, "repo");
    await copyKgiRepo(root);
  }, 120_000);

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("D1: between two local projects refuses «verfeinert» and «beruht_auf», admits «betrifft»; admits all once one holds beyond", async () => {
    for (const bundle of ["projekte/projekt-a", "projekte/projekt-b"]) {
      const r = await call("human", KGI_ALL, "set_bundle_roles", { bundle, scope: "local" });
      expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    }
    const A = await note("projekte/projekt-a", "regel-a");
    const B = await note("projekte/projekt-b", "regel-b");
    const sandra = personOf("sandra.huber");
    const args = (rel: string) => ({ file: A.file, section_id: A.id, rel, target: `taflux://bnd_1c00b1/${B.id}` });
    for (const rel of ["verfeinert", "beruht_auf", "gilt_nur_mit"]) {
      const refused = await call("human", sandra, "set_relation", args(rel));
      expect(refused.isError, rel).toBe(true);
      expect(refused.structuredContent?.error?.reason, rel).toBe("relation_between_local");
      // The refusal names what to use instead (the term with the role).
      expect(refused.structuredContent?.error?.params?.related, rel).toBe("betrifft");
    }
    const related = await call("human", sandra, "set_relation", args("betrifft"));
    expect(related.isError, JSON.stringify(related.structuredContent)).toBeFalsy();
    const shared = await call("human", KGI_ALL, "set_bundle_roles", {
      bundle: "projekte/projekt-b",
      scope: "shared",
    });
    expect(shared.isError, JSON.stringify(shared.structuredContent)).toBeFalsy();
    for (const rel of ["verfeinert", "beruht_auf"]) {
      const admitted = await call("human", sandra, "set_relation", args(rel));
      expect(admitted.isError, JSON.stringify(admitted.structuredContent)).toBeFalsy();
    }
  });

  it("D1 without a term with the role `related`: no edge between two local projects, and the admins get an operational notice", async () => {
    for (const bundle of ["projekte/projekt-a", "projekte/projekt-b"]) {
      const r = await call("human", KGI_ALL, "set_bundle_roles", { bundle, scope: "local" });
      expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    }
    const A = await note("projekte/projekt-a", "regel-a");
    const B = await note("projekte/projekt-b", "regel-b");
    // The role taken off «betrifft» by hand, as in a vocabulary written
    // before ADR 0086.
    const vocabPath = join(root, "schema", "vocabulary.md");
    const vocab = await readFile(vocabPath, "utf8");
    expect(vocab).toContain("      role: related\n");
    await writeFile(vocabPath, vocab.replace("      role: related\n", ""));
    await run("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "no related"]);
    const sandra = personOf("sandra.huber");
    const refused = await call("human", sandra, "set_relation", {
      file: A.file,
      section_id: A.id,
      rel: "betrifft",
      target: `taflux://bnd_1c00b1/${B.id}`,
    });
    expect(refused.isError).toBe(true);
    expect(refused.structuredContent?.error?.reason).toBe("relation_related_missing");
    await operationalNoticesFor(root).flush();
    const notices = await readOperationalNotices(root, Date.now());
    // An error in the knowledge base, not a hint that taflux runs slower.
    expect(notices.find((n) => n.reason === "ops_related_term_missing")?.severity).toBe("knowledge");
    // Within one project the same type is still admitted.
    const A2 = await note("projekte/projekt-a", "regel-a2");
    const within = await call("human", sandra, "set_relation", {
      file: A.file,
      section_id: A.id,
      rel: "betrifft",
      target: `taflux://bnd_1c00a1/${A2.id}`,
    });
    expect(within.isError, JSON.stringify(within.structuredContent)).toBeFalsy();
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
    const args = { file: G.file, section_id: G.id, rel: "betrifft", target: `taflux://bnd_1c0002/${T.id}` };
    const refused = await call("agent", personOf("petra.schmid"), "set_relation", args);
    expect(refused.isError).toBe(true);
    expect(refused.structuredContent?.error?.reason).toBe("relation_unconfirmable");
    const admitted = await call("agent", personOf("martin.graf"), "set_relation", args);
    expect(admitted.isError, JSON.stringify(admitted.structuredContent)).toBeFalsy();
  });
});
