import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import type { Person } from "@taflux/knowledge-store";

import { connectAs, copyKgiRepo, KGI_ALL } from "./helpers.js";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";

/**
 * Moving and superseding a note across bundles (docs/entwurf/kanten-ueber-bundle-grenzen.md,
 * Teil A #tfx-db682d2 and Teil B #tfx-a031d5c, decided 2026-11-26).
 *
 * Set up per test: a note `grundlagen/querbezug.md` (everyone reads it, the
 * management maintains it), and an edge «betrifft» to it from Projekt B
 * (`projekte/projekt-b/fluchtwege.md`, only the group projekt-b reads it).
 *
 * Martin Graf (geschaeftsleitung) maintains `grundlagen`, `normen` and
 * `geschaeftsleitung`, and may not read Projekt B.
 *
 *  - Teil A: a refusal or result names nothing of Projekt B; such places
 *    are counted. Until then `file_referenced` and `kept` named them as
 *    `path#section`.
 *  - Teil B: moving never writes a file the person may not change. Until
 *    then a move to a bundle Projekt B's readers can follow rewrote the
 *    edge in Projekt B's file, under Martin's name.
 */
const NOTE = "grundlagen/querbezug.md";
const REFERRER = "projekte/projekt-b/fluchtwege.md";
const REFERRER_SECTION = "sec-18d2af";
const SECRETS = ["projekte/projekt-b", "fluchtwege.md", REFERRER_SECTION, "Fluchtweglänge"];

const martin: Person = {
  id: "martin.graf",
  name: KGI_PEOPLE["martin.graf"]!.name,
  groups: [...KGI_PEOPLE["martin.graf"]!.groups],
};

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & {
    error?: { reason?: string; params?: Record<string, unknown> };
  };
};

let dir: string;
let root: string;

async function as(person: Person, name: string, args: Record<string, unknown>): Promise<Result> {
  const c = await connectAs(root, "human", { person });
  try {
    return (await c.client.callTool({ name, arguments: args })) as Result;
  } finally {
    await c.close();
  }
}

const head = (): string => execFileSync("git", ["-C", root, "rev-parse", "HEAD"]).toString().trim();

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-edges-leak-"));
  root = join(dir, "repo");
  await copyKgiRepo(root);
  const made = await as(KGI_ALL, "create_section", {
    file: "querbezug.md",
    target_bundle: "grundlagen",
    note_title: "Querbezug",
    title: "Bezug",
    body: "Ein Grundsatz, auf den ein Projekt zeigt.",
    type: "guideline",
    classification: "internal",
  });
  expect(made.isError, JSON.stringify(made.structuredContent)).toBeFalsy();
  const filed = await as(KGI_ALL, "file_note", {
    from: made.structuredContent!["file"],
    to: "grundlagen",
  });
  expect(filed.isError, JSON.stringify(filed.structuredContent)).toBeFalsy();
  expect(filed.structuredContent!["to"]).toBe(NOTE);
  const edge = await as(KGI_ALL, "set_relation", {
    file: REFERRER,
    section_id: REFERRER_SECTION,
    rel: "betrifft",
    target: `bnd_1c0001:${made.structuredContent!["section_id"] as string}`,
  });
  expect(edge.isError, JSON.stringify(edge.structuredContent)).toBeFalsy();
}, 120_000);

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("moving a note named places in bundles the person may not read (Teil A)", () => {
  it("refuses the move to a narrower bundle, counts the place in Projekt B and names nothing of it", async () => {
    const before = await readFile(join(root, REFERRER), "utf8");
    const commit = head();
    const r = await as(martin, "file_note", { from: NOTE, to: "geschaeftsleitung" });
    expect(r.isError).toBe(true);
    expect(r.structuredContent?.error?.reason).toBe("file_referenced_hidden");
    expect(r.structuredContent?.error?.params?.["hidden"]).toBe(1);
    const said = JSON.stringify(r);
    for (const s of SECRETS) expect(said, s).not.toContain(s);
    expect(await readFile(join(root, REFERRER), "utf8")).toBe(before);
    expect(head()).toBe(commit);
  });

  it("names the place, as before, to someone who may read it", async () => {
    const r = await as(KGI_ALL, "file_note", { from: NOTE, to: "geschaeftsleitung" });
    expect(r.isError).toBe(true);
    expect(r.structuredContent?.error?.reason).toBe("file_referenced");
    expect(String(r.structuredContent?.error?.params?.["refs"])).toContain(
      `${REFERRER}#${REFERRER_SECTION}`,
    );
  });

  it("superseding keeps the reference, counts it, and names nothing of Projekt B", async () => {
    const r = await as(martin, "supersede_note", {
      from: NOTE,
      to: "geschaeftsleitung",
      dry_run: true,
    });
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    expect(r.structuredContent?.["kept"]).toEqual([]);
    expect(r.structuredContent?.["kept_hidden"]).toBe(1);
    const said = JSON.stringify(r);
    for (const s of SECRETS) expect(said, s).not.toContain(s);
  });
});

describe("moving never writes a file the person may not change (Teil B)", () => {
  it("refuses a move that would rewrite Projekt B's file, and leaves it untouched", async () => {
    // `normen`: everyone reads it, so Projekt B's readers could follow; until
    // 2026-11-26 the edge in Projekt B was rewritten under Martin's name.
    const before = await readFile(join(root, REFERRER), "utf8");
    const commit = head();
    const r = await as(martin, "file_note", { from: NOTE, to: "normen" });
    expect(r.isError).toBe(true);
    expect(r.structuredContent?.error?.reason).toBe("file_referenced_hidden");
    expect(r.structuredContent?.error?.params?.["hidden"]).toBe(1);
    expect(await readFile(join(root, REFERRER), "utf8")).toBe(before);
    expect(head()).toBe(commit);
  });

  it("superseding leaves Projekt B's file untouched and its reference on the old note", async () => {
    const before = await readFile(join(root, REFERRER), "utf8");
    const r = await as(martin, "supersede_note", { from: NOTE, to: "normen" });
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    expect(r.structuredContent?.["retargeted"]).toBe(0);
    expect(r.structuredContent?.["kept_hidden"]).toBe(1);
    expect(await readFile(join(root, REFERRER), "utf8")).toBe(before);
  });

  it("still rewrites the reference where the person may change the file", async () => {
    const r = await as(KGI_ALL, "file_note", { from: NOTE, to: "normen" });
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    expect(r.structuredContent?.["retargeted"]).toBe(1);
    expect(await readFile(join(root, REFERRER), "utf8")).toContain("bnd_1c0002:");
  });
});
