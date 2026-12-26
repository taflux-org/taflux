import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Person } from "@taflux/knowledge-store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { connectAs, copyKgiRepo, KGI_ALL } from "./helpers.js";

/**
 * Setting a section to superseded by hand (`set_section_state`): the section
 * named as its successor is checked before anything is written
 * (successor-guard.ts), also in another note, and the open note says which
 * one it is.
 *
 * Martin Graf (geschaeftsleitung) maintains `normen` and may not read
 * Projekt B.
 */
const NORM = "normen/fluchtwege-norm.md";
const NORM_RULE = "sec-9581";
const FIRE = "brandschutz/fluchtwege.md";
const FIRE_RULE = "sec-99d2";
const FIRE_ADDRESS = `taflux://bnd_1c0004/${FIRE_RULE}`;
const PROJECT_B = "projekte/projekt-b/fluchtwege.md";
const PROJECT_B_RULE = "sec-18d2";
const PROJECT_B_ADDRESS = `taflux://bnd_1c00b1/${PROJECT_B_RULE}`;
const PROJECT_A = "projekte/projekt-a/stand.md";
const PROJECT_A_RULE = "sec-62ed";

const martin: Person = {
  id: "martin.graf",
  name: KGI_PEOPLE["martin.graf"]!.name,
  groups: [...KGI_PEOPLE["martin.graf"]!.groups],
};

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & {
    error?: { reason?: string; message?: string; params?: Record<string, unknown> };
  };
};

let dir: string;
let root: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-superseded-by-"));
  root = join(dir, "repo");
  await copyKgiRepo(root);
}, 120_000);

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function as(person: Person, name: string, args: Record<string, unknown>): Promise<Result> {
  const c = await connectAs(root, "human", { person });
  try {
    return (await c.client.callTool({ name, arguments: args })) as Result;
  } finally {
    await c.close();
  }
}

const head = (): string => execFileSync("git", ["-C", root, "rev-parse", "HEAD"]).toString().trim();
const read = (file: string): Promise<string> => readFile(join(root, file), "utf8");
const ok = (r: Result, what: string): void => expect(r.isError, `${what}: ${JSON.stringify(r)}`).toBeFalsy();

const supersede = (person: Person, file: string, section_id: string, superseded_by: string): Promise<Result> =>
  as(person, "set_section_state", {
    file,
    section_id,
    patch: { validity: "superseded", superseded_by, retention: "history" },
  });

/** Refused for this reason, and nothing was written. */
async function refused(run: () => Promise<Result>, file: string, reason: string): Promise<Result> {
  const [commit, text] = [head(), await read(file)];
  const r = await run();
  expect(r.isError, JSON.stringify(r)).toBe(true);
  expect(r.structuredContent?.error?.reason).toBe(reason);
  expect(head()).toBe(commit);
  expect(await read(file)).toBe(text);
  return r;
}

describe("the section named as successor", () => {
  it("may be in another note, when it exists and is current", async () => {
    ok(await supersede(martin, NORM, NORM_RULE, FIRE_ADDRESS), "supersede");
    expect(await read(NORM)).toContain(`superseded_by: ${FIRE_ADDRESS}`);
  });

  it("one that does not exist and one she may not read are refused in the same words", async () => {
    const none = "taflux://bnd_1c0004/sec-ffffff";
    const missing = await refused(() => supersede(martin, NORM, NORM_RULE, none), NORM, "successor_missing");
    const hidden = await refused(
      () => supersede(martin, NORM, NORM_RULE, PROJECT_B_ADDRESS),
      NORM,
      "successor_missing",
    );
    const words = (r: Result, target: string): string =>
      JSON.stringify(r.structuredContent?.error).replaceAll(target, "TARGET");
    expect(words(hidden, PROJECT_B_ADDRESS)).toBe(words(missing, none));
    // The other side: someone who may read it may name it.
    ok(await supersede(KGI_ALL, NORM, NORM_RULE, PROJECT_B_ADDRESS), "supersede");
  });

  it("the section itself is refused", async () => {
    await refused(() => supersede(KGI_ALL, NORM, NORM_RULE, NORM_RULE), NORM, "successor_self");
    await refused(
      () => supersede(KGI_ALL, NORM, NORM_RULE, `taflux://bnd_1c0002/${NORM_RULE}`),
      NORM,
      "successor_self",
    );
  });

  it("one that is superseded itself is refused", async () => {
    ok(await supersede(KGI_ALL, FIRE, FIRE_RULE, PROJECT_B_ADDRESS), "supersede");
    await refused(() => supersede(KGI_ALL, NORM, NORM_RULE, FIRE_ADDRESS), NORM, "successor_not_current");
  });

  it("not between two rules that each hold only in their own bundle; once one holds beyond it, yes", async () => {
    for (const bundle of ["projekte/projekt-a", "projekte/projekt-b"]) {
      ok(await as(KGI_ALL, "set_bundle_roles", { bundle, scope: "local" }), bundle);
    }
    const run = (): Promise<Result> => supersede(KGI_ALL, PROJECT_A, PROJECT_A_RULE, PROJECT_B_ADDRESS);
    await refused(run, PROJECT_A, "successor_between_local");
    ok(await as(KGI_ALL, "set_bundle_roles", { bundle: "projekte/projekt-b", scope: "shared" }), "shared");
    ok(await run(), "supersede");
  });

  it("the edge can be set and confirmed after it, as the editor does", async () => {
    ok(await supersede(KGI_ALL, NORM, NORM_RULE, PROJECT_B_ADDRESS), "supersede");
    const edge = { file: PROJECT_B, section_id: PROJECT_B_RULE, rel: "ersetzt" };
    const set = await as(KGI_ALL, "set_relation", { ...edge, target: `${NORM}#${NORM_RULE}` });
    ok(set, "set_relation");
    const target = set.structuredContent!.target;
    expect(target).toBe(`taflux://bnd_1c0002/${NORM_RULE}`);
    ok(await as(KGI_ALL, "settle_relation", { ...edge, target, decision: "confirm" }), "settle_relation");
    expect(await read(PROJECT_B)).toContain(`type: ersetzt, to: ${target as string}, state: confirmed`);
  });
});

describe("the open note names the successor", () => {
  it("without an edge too, and only to someone who may read it", async () => {
    ok(await supersede(KGI_ALL, NORM, NORM_RULE, PROJECT_B_ADDRESS), "supersede");
    // Waits until the index service has read the commit.
    ok(await as(KGI_ALL, "find_sections", { view: "all", words: [NORM_RULE], fresh: true }), "find_sections");

    const all = await as(KGI_ALL, "note_context", { file: NORM });
    ok(all, "note_context");
    const successors = all.structuredContent!.successors as Record<string, { file: string; id: string; title: string }>;
    expect(successors[NORM_RULE]).toMatchObject({ file: PROJECT_B, id: PROJECT_B_RULE });
    expect(successors[NORM_RULE]!.title).not.toBe("");

    const his = await as(martin, "note_context", { file: NORM });
    ok(his, "note_context");
    expect(his.structuredContent!.successors).toBeUndefined();
    expect(JSON.stringify(his.structuredContent)).not.toContain(PROJECT_B);
  });
});
