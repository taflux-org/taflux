import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { buildServer } from "../src/server.js";
import { testIndexHarness } from "../src/indexer/test-harness.js";
import { termForRole } from "@taflux/knowledge-store";
import { copyKgiRepo, KGI_ALL } from "./helpers.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { loadBundleMap } from "../src/bundle-registry.js";
import { loadVocabulary } from "../src/operations/write-path.js";

/**
 * «Konsistenz prüfen» (decided 2026-11-21): compares the search index of
 * every trust space and the directory with what the notes in git give,
 * counts doubled section ids, reports numbers. Since ADR 0064 per bundle
 * (`check_bundle`, summed over every bundle here) and a round over every
 * bundle (`check_consistency`); the directory's differing notes are read
 * again by the check, the search index is not repaired (until ADR 0064 the
 * check repaired nothing, and «neu einlesen» repaired both).
 *
 * It is also the check that writing the search index many rows at a time
 * (`upsertMany`, Schritt 10) writes what one row at a time wrote: after a
 * full pass over the demo, every space must match a pass worked out anew,
 * row by row and edge by edge. Gegenprobe: a row changed by hand in each
 * space and in the directory is found, and «neu einlesen» repairs it.
 */

let dir: string;
let root: string;
let client: Client;
let close: () => Promise<void>;

type Report = {
  consistent: boolean;
  spaces: { space: string; rows: number; differing_notes: number }[];
  directory: { notes: number; differing_notes: number } | null;
  doubled_ids: number;
};

type BundleReport = {
  consistent: boolean;
  path: string;
  spaces: { space: string; rows: number; differing_notes: number }[];
  directory: { notes: number; differing_notes: number; repaired: number } | null;
  doubled_ids: number;
};

/** Every bundle's paths, as list_bundles names them. */
async function bundlePaths(): Promise<string[]> {
  const res = (await client.callTool({ name: "list_bundles", arguments: {} })) as {
    structuredContent?: { bundles: { path: string }[] };
  };
  return res.structuredContent!.bundles.map((b) => b.path);
}

/** One bundle's check (ADR 0064). */
async function checkOne(path: string): Promise<BundleReport> {
  const res = (await client.callTool({ name: "check_bundle", arguments: { bundle: path } })) as {
    isError?: boolean;
    structuredContent?: BundleReport;
  };
  expect(res.isError, JSON.stringify(res).slice(0, 400)).not.toBe(true);
  return res.structuredContent!;
}

/**
 * The check of every bundle, summed per space and for the directory: what
 * the check over every note answered until ADR 0064. `repaired` and the
 * bundles with a difference besides.
 */
async function check(): Promise<Report & { repaired: number; differ: string[] }> {
  const out: Report & { repaired: number; differ: string[] } = {
    consistent: true,
    spaces: [],
    directory: { notes: 0, differing_notes: 0 },
    doubled_ids: 0,
    repaired: 0,
    differ: [],
  };
  for (const path of await bundlePaths()) {
    const r = await checkOne(path);
    for (const s of r.spaces) {
      const sum = out.spaces.find((x) => x.space === s.space) ?? { space: s.space, rows: 0, differing_notes: 0 };
      if (!out.spaces.includes(sum)) out.spaces.push(sum);
      sum.rows += s.rows;
      sum.differing_notes += s.differing_notes;
    }
    out.directory!.notes += r.directory?.notes ?? 0;
    out.directory!.differing_notes += r.directory?.differing_notes ?? 0;
    out.repaired += r.directory?.repaired ?? 0;
    out.doubled_ids += r.doubled_ids;
    out.consistent &&= r.consistent;
    if (r.spaces.some((x) => x.differing_notes > 0)) out.differ.push(path);
  }
  return out;
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-consistency-"));
  root = join(dir, "repo");
  await copyKgiRepo(root);
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  // A section id twice in one note (an error in the knowledge base, made
  // by hand): counted, not refused.
  const st = "    - { id: sec-9d0001, validity: current, tier: binding, classification: internal, curation: human_only }";
  await writeFile(
    join(root, "grundlagen", "doppelt.md"),
    `---\ntitle: Doppelt\ntaflux:\n  sections:\n${st}\n---\n\n## Erst {#sec-9d0001}\n\nA.\n\n## Kopie {#sec-9d0001}\n\nB.\n`,
  );
  execFileSync("git", ["-C", root, "add", "-A"], { env });
  execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@taflux.test", "commit", "-q", "-m", "doppelt"], { env });
  // The demo tree has roles; since ADR 0051 they apply (a person in every group).
  const asker = KGI_ALL;
  const server = buildServer({ currentPerson: () => asker, bundleRoot: root, author: { name: "t", email: "t@taflux.test" }, actor: "human" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "consistency-test", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  close = async () => {
    await client.close();
    await server.close();
  };
  // The first pass: everything read and written many rows at a time.
  await client.callTool({ name: "directory_overview", arguments: {} });
}, 300_000);

afterAll(async () => {
  await close?.();
  await rm(dir, { recursive: true, force: true });
});

describe("the consistency check", () => {
  it("finds the written index and directory equal to git; counts the doubled id", async () => {
    const r = await check();
    expect(r.spaces.length).toBeGreaterThanOrEqual(2);
    for (const s of r.spaces) expect(s.differing_notes, s.space).toBe(0);
    expect(r.spaces.some((s) => s.rows > 0)).toBe(true);
    expect(r.directory?.differing_notes).toBe(0);
    expect(r.directory!.notes).toBeGreaterThan(10);
    expect(r.doubled_ids).toBe(1);
    expect(r.consistent).toBe(false);
  }, 300_000);

  it("starts a round over every bundle; each bundle's result appears in list_bundles", async () => {
    const res = (await client.callTool({ name: "check_consistency", arguments: {} })) as {
      isError?: boolean;
      structuredContent?: { started: boolean; bundles: number };
    };
    expect(res.isError).not.toBe(true);
    const paths = await bundlePaths();
    // Every bundle, and the unit of the notes outside every bundle.
    expect(res.structuredContent).toEqual({ started: true, bundles: paths.length + 1 });
    const listed = (await client.callTool({ name: "list_bundles", arguments: {} })) as {
      structuredContent?: {
        bundles: { path: string; check?: { checked_at: string; differing: number; doubled: number } }[];
        outside_check?: { differing: number };
      };
    };
    const bundles = listed.structuredContent!.bundles;
    for (const b of bundles) expect(b.check, b.path).toBeDefined();
    expect(bundles.filter((b) => b.check!.doubled > 0).map((b) => b.path)).toEqual(["grundlagen"]);
    expect(listed.structuredContent!.outside_check?.differing).toBe(0);
  }, 300_000);

  it("names a row changed by hand in each space and in the directory; the directory is read again, «Bundle neu einlesen» repairs the rest", async () => {
    const before = await check();
    for (const s of before.spaces.filter((x) => x.rows > 0)) {
      await testIndexHarness()!.settled(root);
      const db = new pg.Client({ connectionString: testIndexHarness()!.databaseUrlFor(root, s.space) });
      await db.connect();
      // By key: `docs` is split into one table per bundle, where a row
      // position (ctid) is not unique.
      const one = (await db.query<{ file: string; section_id: string }>(
        "SELECT file, section_id FROM docs ORDER BY file, section_id LIMIT 1",
      )).rows[0]!;
      await db.query("UPDATE docs SET title = title || ' (von Hand)' WHERE file = $1 AND section_id = $2", [
        one.file,
        one.section_id,
      ]);
      await db.end();
    }
    await testIndexHarness()!.settled(root);
    const closed = new pg.Client({ connectionString: testIndexHarness()!.databaseUrlFor(root, "local") });
    await closed.connect();
    await closed.query(
      "UPDATE catalog.sections SET title = title || ' (von Hand)' WHERE (note_id, section_id) = (SELECT note_id, section_id FROM catalog.sections ORDER BY note_id, section_id LIMIT 1)",
    );
    await closed.end();

    const found = await check();
    for (const s of found.spaces.filter((x) => x.rows > 0)) expect(s.differing_notes, s.space).toBe(1);
    expect(found.directory?.differing_notes).toBe(1);
    expect(found.repaired).toBe(1);

    // The directory was read again by the check (ADR 0064); the search
    // index still differs until its bundle is read again.
    const second = await check();
    expect(second.directory?.differing_notes).toBe(0);
    for (const s of second.spaces.filter((x) => x.rows > 0)) expect(s.differing_notes, s.space).toBe(1);

    for (const path of second.differ) {
      const res = (await client.callTool({ name: "rebuild_index", arguments: { bundle: path } })) as { isError?: boolean };
      expect(res.isError, path).not.toBe(true);
    }
    const after = await check();
    for (const s of after.spaces) expect(s.differing_notes, s.space).toBe(0);
    expect(after.directory?.differing_notes).toBe(0);
  }, 300_000);

  it("a small pass resolves edge targets from the directory as reading every note did", async () => {
    // Since 2026-11-22 a small pass asks the directory where a section
    // `bnd_…:sec-…` lives, corrected by the notes changed since. One
    // commit by hand: a note gets edges to a section the directory knows
    // (unchanged file) and to one that is new in a changed file; and the
    // check, which works everything out from git, must find no difference.
    const fs = new BundleFileSystem(root);
    const bundles = await loadBundleMap(fs);
    const gl = bundles.byPath("geschaeftsleitung")!.bundle_id;
    const exc = termForRole(await loadVocabulary(fs), "exception")!;
    const st = (id: string, edges = "") =>
      `    - { id: ${id}, validity: current, tier: binding, classification: internal, curation: human_only${edges} }`;
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
    const commit = (m: string) => {
      execFileSync("git", ["-C", root, "add", "-A"], { env });
      execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@taflux.test", "commit", "-q", "-m", m], { env });
    };
    const ziel = (extra: boolean) =>
      `---\ntitle: Ziel\ntaflux:\n  sections:\n${st("sec-9e0001")}${extra ? `\n${st("sec-9e0002")}` : ""}\n---\n\n## Alt {#sec-9e0001}\n\nA.\n` +
      (extra ? "\n## Neu {#sec-9e0002}\n\nB.\n" : "");
    const quelle = (edges: string) =>
      `---\ntitle: Quelle\ntaflux:\n  sections:\n${st("sec-9e0003", edges)}\n---\n\n## Quelle {#sec-9e0003}\n\nC.\n`;
    await writeFile(join(root, "geschaeftsleitung", "ziel.md"), ziel(false));
    await writeFile(join(root, "grundlagen", "quelle.md"), quelle(""));
    commit("ziel und quelle");
    const service = testIndexHarness()!.serviceFor(root)! as unknown as { changed(): void; settled(): Promise<void> };
    service.changed();
    await service.settled();
    // Only changes (M): a small pass that resolves the targets itself.
    await writeFile(join(root, "geschaeftsleitung", "ziel.md"), ziel(true));
    await writeFile(
      join(root, "grundlagen", "quelle.md"),
      quelle(`, edges: [{ type: ${exc}, to: "${gl}:sec-9e0001", state: confirmed }, { type: ${exc}, to: "${gl}:sec-9e0002", state: confirmed }]`),
    );
    commit("zwei kanten");
    service.changed();
    await service.settled();
    const r = await check();
    for (const s of r.spaces) expect(s.differing_notes, s.space).toBe(0);
    expect(r.directory?.differing_notes).toBe(0);
    // It means something: both edges are there, with the target's file.
    await testIndexHarness()!.settled(root);
    const db = new pg.Client({ connectionString: testIndexHarness()!.databaseUrlFor(root, "local") });
    await db.connect();
    const edges = (
      await db.query<{ dst_file: string; dst_id: string }>(
        "SELECT dst_file, dst_id FROM edges WHERE src_file = 'grundlagen/quelle.md' ORDER BY dst_id",
      )
    ).rows;
    await db.end();
    expect(edges).toEqual([
      { dst_file: "geschaeftsleitung/ziel.md", dst_id: "sec-9e0001" },
      { dst_file: "geschaeftsleitung/ziel.md", dst_id: "sec-9e0002" },
    ]);
  }, 300_000);

  it("a change to the vocabulary or the roles writes only the copy for the cloud (ADR 0033, 0034)", async () => {
    // Until 2026-11-22 every file under schema/ read everything again; for
    // a day the vocabulary still read the whole directory. Now no row of
    // the search index or the directory depends on vocabulary, roles or
    // repo settings: a change writes only the copy of these files for the
    // endpoint without the folder (`meta_files` in the database `cloud`).
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
    const commit = (m: string) => {
      execFileSync("git", ["-C", root, "add", "-A"], { env });
      execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@taflux.test", "commit", "-q", "-m", m], { env });
    };
    const service = testIndexHarness()!.serviceFor(root)! as unknown as { changed(): void; settled(): Promise<void> };
    service.changed();
    await service.settled();
    await testIndexHarness()!.settled(root);
    const local = new pg.Client({ connectionString: testIndexHarness()!.databaseUrlFor(root, "local") });
    await testIndexHarness()!.settled(root);
    const cloud = new pg.Client({ connectionString: testIndexHarness()!.databaseUrlFor(root, "cloud") });
    await local.connect();
    await cloud.connect();
    const state = async () => ({
      // A row's version (xmin) changes when the row is written again.
      docs: (await local.query("SELECT file, section_id, xmin::text AS v FROM docs ORDER BY 1, 2")).rows,
      directory: (
        await local.query(
          "SELECT n.path, s.section_id, s.xmin::text AS v, s.review_interval FROM catalog.sections s JOIN catalog.notes n USING (note_id) ORDER BY 1, 2",
        )
      ).rows,
      metaLocal: (await local.query("SELECT path FROM meta_files")).rows,
      metaCloud: (await cloud.query("SELECT path, content FROM meta_files ORDER BY path")).rows,
    });
    try {
      const before = await state();
      // The directory holds a section's own interval only: a guideline
      // without its own has none (the vocabulary's 6M is not copied).
      expect(before.metaLocal).toEqual([]);
      const { readFile } = await import("node:fs/promises");
      const vocabPath = join(root, "schema", "vocabulary.md");
      const vocab = await readFile(vocabPath, "utf8");
      expect(vocab).toContain("default_review_interval: 6M");
      expect(before.directory.some((r) => r.review_interval === "6M")).toBe(false);
      await writeFile(vocabPath, vocab.replace("default_review_interval: 6M", "default_review_interval: 3M"));
      commit("Prüfintervall der Leitfäden");
      service.changed();
      await service.settled();
      const afterVocab = await state();
      // Not one row written again, in the search index or the directory.
      expect(afterVocab.docs).toEqual(before.docs);
      expect(afterVocab.directory).toEqual(before.directory);
      // The copy for the cloud: the new text; none in the closed database.
      expect(afterVocab.metaCloud.find((m) => m.path === "schema/vocabulary.md")?.content).toContain("3M");
      expect(afterVocab.metaLocal).toEqual([]);
      const r1 = await check();
      for (const s of r1.spaces) expect(s.differing_notes, s.space).toBe(0);
      expect(r1.directory?.differing_notes).toBe(0);

      const rolesPath = join(root, "schema", "roles.md");
      const roles = await readFile(rolesPath, "utf8");
      await writeFile(rolesPath, `${roles.trimEnd()}\n\n`);
      commit("Rollen");
      service.changed();
      await service.settled();
      const afterRoles = await state();
      expect(afterRoles.docs).toEqual(afterVocab.docs);
      expect(afterRoles.directory).toEqual(afterVocab.directory);
      const r2 = await check();
      for (const s of r2.spaces) expect(s.differing_notes, s.space).toBe(0);
      expect(r2.directory?.differing_notes).toBe(0);
    } finally {
      await local.end();
      await cloud.end();
    }
  }, 300_000);
});
