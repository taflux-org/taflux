import { execSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HashingEmbedder } from "@taflux/retrieval";
import { testPgUrl } from "@taflux/retrieval/testing";
import pg from "pg";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { NullAuditLog } from "../src/audit.js";
import { loadBundleMap } from "../src/bundle-registry.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import { type BundleCheckReport, Indexer } from "../src/indexer/indexer.js";
import { checkCycleDaysFromEnv, startRollingCheck } from "../src/indexer/rolling-check.js";
import { operationalNoticesFor, readOperationalNotices } from "../src/operational-notices.js";

/**
 * The rolling check per bundle (ADR 0064).
 *
 *  - The check of one bundle compares that bundle's rows, edges and
 *    directory entries with git; over all units together it sees what the
 *    check over every note saw (ADR 0027), and a row changed by hand is
 *    found in its own bundle only.
 *  - The directory's differing notes are read again by the check; the
 *    search index is not repaired: «Bundle neu einlesen» does that.
 *  - Regel 3 after a small pass compares only the bundles the pass wrote;
 *    the first pass of a process compares every note, as before.
 *  - The round takes a never-checked bundle first, then the one checked
 *    longest ago; `''` (outside every bundle) is a unit too.
 *  - «Vektoren neu berechnen» for one bundle sends only its sections to the
 *    model again.
 *
 * Two fresh databases per test (`local`, the most closed; `cloud`) and a
 * copy of the demo «Ingenieurbüro», as in bundle-pass.test.ts.
 */

const PG_URL = testPgUrl();
const EXAMPLE = inject("kgiTree");
const X = "brandschutz";
const Y = "geschaeftsleitung";

let root: string;
let dbs: { local: string; cloud: string };
let admin: pg.Client;
const created: string[] = [];

function urlFor(db: string): string {
  const u = new URL(PG_URL!);
  u.pathname = `/${db}`;
  return u.toString();
}

async function query<T = Record<string, unknown>>(url: string, sql: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows as T[];
  } finally {
    await c.end();
  }
}

const git = (args: string) => execSync(`git ${args}`, { cwd: root, encoding: "utf8" }).trim();
const commit = (msg: string) => {
  git("add -A");
  git(`-c user.name=t -c user.email=t@t commit -qm ${JSON.stringify(msg)}`);
};

function newIndexer(): Indexer {
  return new Indexer({
    git: new SystemGit(root),
    embedder: new HashingEmbedder(256),
    spaces: [
      { name: "local", url: dbs.local },
      { name: "cloud", url: dbs.cloud },
    ],
    audit: new NullAuditLog(),
    log: () => undefined,
  });
}

async function idOf(path: string): Promise<string> {
  return (await loadBundleMap(new BundleFileSystem(root))).byPath(path)!.bundle_id;
}

const differing = (r: BundleCheckReport, space: string) => r.spaces.find((s) => s.space === space)?.differing_notes;

describe("the rolling check per bundle (ADR 0064)", () => {
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "taflux-rolling-"));
    cpSync(EXAMPLE, root, { recursive: true });
    const ignore = existsSync(join(root, ".gitignore")) ? readFileSync(join(root, ".gitignore"), "utf8") : "";
    writeFileSync(join(root, ".gitignore"), `${ignore}\n.taflux/\n`);
    execSync("git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init", { cwd: root });
    admin = new pg.Client({ connectionString: PG_URL });
    await admin.connect();
    const tag = Math.random().toString(36).slice(2, 8);
    const names = { local: `taflux_t_rcl_${tag}`, cloud: `taflux_t_rcc_${tag}` };
    for (const n of Object.values(names)) {
      await admin.query(`CREATE DATABASE ${n}`);
      created.push(n);
      await query(urlFor(n), "CREATE EXTENSION IF NOT EXISTS vector");
      await query(urlFor(n), "CREATE EXTENSION IF NOT EXISTS pg_search");
    }
    dbs = { local: urlFor(names.local), cloud: urlFor(names.cloud) };
  });

  afterEach(async () => {
    for (const n of created.splice(0)) await admin.query(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`);
    await admin.end();
    rmSync(root, { recursive: true, force: true });
  });

  it("over all units sees what the check over every note sees; a row changed by hand is found in its own bundle only", async () => {
    const indexer = newIndexer();
    try {
      await indexer.sync();
      const whole = await indexer.checkConsistency();
      const units = await indexer.checkUnits();
      expect(units.at(-1)).toEqual({ bundle_id: "", path: "" });
      const reports: BundleCheckReport[] = [];
      for (const u of units) reports.push(await indexer.checkBundle(u.bundle_id));
      for (const r of reports) {
        for (const s of r.spaces) expect(s.differing_notes, `${r.path} ${s.space}`).toBe(0);
        expect(r.directory?.differing_notes, `${r.path} directory`).toBe(0);
      }
      // The units together hold every row and every note, once.
      for (const s of whole.spaces) {
        expect(
          reports.reduce((n, r) => n + (r.spaces.find((x) => x.space === s.space)?.rows ?? 0), 0),
          s.space,
        ).toBe(s.rows);
      }
      expect(reports.reduce((n, r) => n + (r.directory?.notes ?? 0), 0)).toBe(whole.directory!.notes);
      expect(reports.reduce((n, r) => n + r.doubled_ids, 0)).toBe(whole.doubled_ids);

      // No notice while everything matches (ADR 0065).
      await operationalNoticesFor(root).flush();
      expect((await readOperationalNotices(root)).map((n) => n.reason)).not.toContain("ops_check_differs");

      // By hand: a row of X in the search index, a section of X in the directory.
      const x = await idOf(X);
      const y = await idOf(Y);
      const [row] = await query<{ file: string; section_id: string }>(
        dbs.local,
        "SELECT file, section_id FROM docs WHERE bundle_id = $1 ORDER BY file, section_id LIMIT 1",
        [x],
      );
      await query(dbs.local, "UPDATE docs SET title = title || ' (von Hand)' WHERE file = $1 AND section_id = $2", [
        row!.file,
        row!.section_id,
      ]);
      await query(
        dbs.local,
        `UPDATE catalog.sections SET title = title || ' (von Hand)'
          WHERE (note_id, section_id) = (SELECT s.note_id, s.section_id FROM catalog.sections s
                                          WHERE s.bundle_id = $1 ORDER BY s.note_id, s.section_id LIMIT 1)`,
        [x],
      );
      const found = await indexer.checkBundle(x);
      expect(differing(found, "local")).toBe(1);
      expect(differing(found, "cloud")).toBe(0);
      expect(found.directory).toMatchObject({ differing_notes: 1, repaired: 1 });
      // The admins learn of it as an error in taflux (ADR 0065).
      await operationalNoticesFor(root).flush();
      const notice = (await readOperationalNotices(root)).find((n) => n.reason === "ops_check_differs");
      expect(notice).toMatchObject({ severity: "error", open: true });
      expect(notice!.examples[0]!.params).toEqual({ bundle: X, count: 2 });
      const other = await indexer.checkBundle(y);
      expect(differing(other, "local")).toBe(0);
      expect(other.directory?.differing_notes).toBe(0);

      // The directory was read again; the search index was not (ADR 0027).
      const again = await indexer.checkBundle(x);
      expect(again.directory?.differing_notes).toBe(0);
      expect(differing(again, "local")).toBe(1);

      // «Bundle neu einlesen» repairs it, and only that bundle is read.
      const report = await indexer.sync({ bundles: [x] });
      expect(report.spaces.find((s) => s.space === "local")?.mode).toBe("incremental");
      const fixed = await indexer.checkBundle(x);
      expect(differing(fixed, "local")).toBe(0);
      const all = await indexer.checkConsistency();
      for (const s of all.spaces) expect(s.differing_notes, s.space).toBe(0);
      expect(all.directory?.differing_notes).toBe(0);
    } finally {
      await indexer.close();
    }
  }, 300_000);

  it("Regel 3 after a small pass compares only the bundles it wrote; the first pass of a process compares every note", async () => {
    const blobOf = async (path: string) =>
      (await query<{ blob: string }>(dbs.local, "SELECT blob FROM catalog.notes WHERE path = $1", [path]))[0]?.blob;
    const pathsIn = async (bundle: string, n: number) =>
      (
        await query<{ path: string }>(
          dbs.local,
          "SELECT path FROM catalog.notes WHERE path LIKE $1 ORDER BY path LIMIT $2",
          [`${bundle}/%`, n],
        )
      ).map((r) => r.path);
    const indexer = newIndexer();
    let inY = "";
    let rightY: string | undefined;
    try {
      await indexer.sync();
      const inX = await pathsIn(X, 2);
      [inY] = (await pathsIn(Y, 1)) as [string];
      const rightX = await blobOf(inX[1]!);
      rightY = await blobOf(inY);
      expect(rightX).toBe(git(`rev-parse HEAD:${inX[1]}`));
      await query(dbs.local, "UPDATE catalog.notes SET blob = 'falsch' WHERE path = ANY($1)", [[inX[1], inY]]);

      // A commit in X: the other note of X is compared and read again; Y is not.
      appendFileSync(join(root, inX[0]!), "\nEin Satz mehr.\n");
      commit("x");
      await indexer.sync();
      expect(await blobOf(inX[1]!)).toBe(rightX);
      expect(await blobOf(inY)).toBe("falsch");
    } finally {
      await indexer.close();
    }
    // A new process: its first pass compares every note.
    const fresh = newIndexer();
    try {
      await fresh.sync();
      expect(await blobOf(inY)).toBe(rightY);
    } finally {
      await fresh.close();
    }
  }, 300_000);

  it("the round takes a never-checked bundle first, then the one checked longest ago", async () => {
    const indexer = newIndexer();
    try {
      await indexer.sync();
      const units = await indexer.checkUnits();
      expect(units.length).toBeGreaterThan(2);
      const first = await indexer.nextCheckUnit();
      expect(first).toEqual({ unit: units[0], units: units.length });
      await indexer.checkBundle(units[0]!.bundle_id);
      expect((await indexer.nextCheckUnit())!.unit).toEqual(units[1]);
      for (const u of units.slice(1)) await indexer.checkBundle(u.bundle_id);
      // Every one checked: the oldest again.
      expect((await indexer.nextCheckUnit())!.unit).toEqual(units[0]);
      const checks = await indexer.bundleChecks();
      expect(checks.map((c) => c.bundle_id).sort()).toEqual(units.map((u) => u.bundle_id).sort());
      expect(checks.every((c) => c.differing === 0)).toBe(true);
      // A bundle id that is none at HEAD is refused, not checked as empty.
      await expect(indexer.checkBundle("bnd_ffffff")).rejects.toThrow(/no bundle/);
    } finally {
      await indexer.close();
    }
  }, 300_000);

  it("vectors anew for one bundle: only its sections go to the model again", async () => {
    const indexer = newIndexer();
    try {
      await indexer.sync();
      const x = await idOf(X);
      const n = (await query<{ n: string }>(dbs.local, "SELECT count(*) AS n FROM docs WHERE bundle_id = $1", [x]))[0]!
        .n;
      const r = await indexer.reembed(x);
      expect(r.forgotten).toBeGreaterThan(0);
      expect(r.report.vectors.computed).toBeGreaterThan(0);
      expect(r.report.vectors.computed).toBeLessThanOrEqual(Number(n));
      // Nothing else was forgotten: a pass now computes nothing.
      expect((await indexer.sync({ bundles: [await idOf(Y)] })).vectors.computed).toBe(0);
      const all = await indexer.checkConsistency();
      for (const s of all.spaces) expect(s.differing_notes, s.space).toBe(0);
    } finally {
      await indexer.close();
    }
  }, 300_000);
});

describe("the timing of the rolling check (ADR 0064)", () => {
  it("a round started by hand checks every unit, one after another; switched off it checks none", async () => {
    const checked: string[] = [];
    const fake = {
      checkUnits: async () => [
        { bundle_id: "bnd_000001", path: "a" },
        { bundle_id: "bnd_000002", path: "b" },
        { bundle_id: "", path: "" },
      ],
      nextCheckUnit: async () => undefined,
      checkBundle: async (id: string) => {
        checked.push(id);
        return { bundle_id: id, path: id, commit: "c", spaces: [], directory: null, doubled_ids: 0 };
      },
    };
    const on = startRollingCheck(fake, { cycleDays: 7, log: () => undefined, firstAfterMs: 10_000_000 });
    try {
      expect(await on.startRound()).toBe(3);
      await new Promise((r) => setTimeout(r, 3_000));
      expect(checked).toEqual(["bnd_000001", "bnd_000002", ""]);
    } finally {
      on.stop();
    }
    checked.length = 0;
    const off = startRollingCheck(fake, { cycleDays: 0, log: () => undefined });
    try {
      await off.startRound();
      await new Promise((r) => setTimeout(r, 1_500));
      expect(checked).toEqual([]);
    } finally {
      off.stop();
    }
  }, 20_000);

  it("reads the days per round from the environment and refuses what it cannot read", () => {
    expect(checkCycleDaysFromEnv({})).toBe(7);
    expect(checkCycleDaysFromEnv({ TAFLUX_INDEXER_CHECK_CYCLE_DAYS: " " })).toBe(7);
    expect(checkCycleDaysFromEnv({ TAFLUX_INDEXER_CHECK_CYCLE_DAYS: "3" })).toBe(3);
    expect(checkCycleDaysFromEnv({ TAFLUX_INDEXER_CHECK_CYCLE_DAYS: "0" })).toBe(0);
    expect(() => checkCycleDaysFromEnv({ TAFLUX_INDEXER_CHECK_CYCLE_DAYS: "eine Woche" })).toThrow(/unreadable/);
    expect(() => checkCycleDaysFromEnv({ TAFLUX_INDEXER_CHECK_CYCLE_DAYS: "-1" })).toThrow(/unreadable/);
  });
});
