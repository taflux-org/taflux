import { testPgUrl } from "@taflux/retrieval/testing";
import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import pg from "pg";

import { HashingEmbedder, PostgresCatalog, PostgresVecIndex, type FullWrite } from "@taflux/retrieval";

import { SystemGit } from "../src/git-adapter.js";
import { NullAuditLog } from "../src/audit.js";
import { Indexer } from "../src/indexer/indexer.js";
import { operationalNoticesFor, readOperationalNotices } from "../src/operational-notices.js";

/**
 * A full pass in portions (ADR 0067, decided 2026-11-30). Until then a full
 * pass held every note at once: 5.7 GB at 100 000 notes, more than Node
 * allows without being told. Now the directory is brought to the commit
 * first; then each portion of notes is read, worked out, written into each
 * space's open transaction and let go, and the far ends of the edges come
 * from the directory, as in a small pass (ADR 0059).
 *
 * Both sides:
 *  - in portions the spaces hold what a pass over every note at once
 *    writes: the consistency check (which still works every note out at
 *    once) finds no difference, and the term counts and the metadata copy
 *    are the same as with one portion;
 *  - if the directory cannot be written, the full pass does not start: the
 *    spaces keep what they had (here: nothing), the admins get an
 *    operational notice, and the next pass does it.
 */

const PG_URL = testPgUrl();
const EXAMPLE = inject("kgiTree");

let root: string;
let dbs: { local: string; cloud: string };
let admin: pg.Client;
const created: string[] = [];

function newIndexer(portionNotes: number): Indexer {
  return new Indexer({
    git: new SystemGit(root),
    embedder: new HashingEmbedder(256),
    spaces: [
      { name: "local", url: dbs.local },
      { name: "cloud", url: dbs.cloud },
    ],
    audit: new NullAuditLog(),
    log: () => undefined,
    portionNotes,
  });
}

function urlFor(db: string): string {
  const u = new URL(PG_URL!);
  u.pathname = `/${db}`;
  return u.toString();
}

async function query(url: string, sql: string): Promise<Record<string, unknown>[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query(sql)).rows;
  } finally {
    await c.end();
  }
}

/** The commit a table's marker names; null when there is none yet. */
async function markerIn(url: string, table: string): Promise<string | null> {
  try {
    const rows = await query(url, `SELECT indexed_commit FROM ${table}`);
    return (rows[0]?.["indexed_commit"] as string | null | undefined) ?? null;
  } catch {
    return null;
  }
}

/** What a space holds besides `docs` and `edges`, and how many of those. */
async function heldBy(url: string): Promise<string> {
  const terms = await query(url, "SELECT kind, term, count FROM term_usage ORDER BY kind, term");
  const meta = await query(url, "SELECT path, md5(content) AS c FROM meta_files ORDER BY path");
  const [docs] = await query(url, "SELECT count(*)::int AS n FROM docs");
  const [edges] = await query(url, "SELECT count(*)::int AS n FROM edges");
  return JSON.stringify({ terms, meta, docs: docs!["n"], edges: edges!["n"] });
}

/** Counts the portions each database took in a full pass. */
async function portionsOf(f: () => Promise<unknown>): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const begin = PostgresVecIndex.prototype.beginFullWrite;
  PostgresVecIndex.prototype.beginFullWrite = async function (this: PostgresVecIndex): Promise<FullWrite> {
    const url = (this as unknown as { pool: { options: { connectionString: string } } }).pool.options.connectionString;
    const db = url === dbs.local ? "local" : "cloud";
    const w = await begin.apply(this);
    out[db] = 0;
    return {
      ...w,
      add: (notes) => {
        out[db]! += 1;
        return w.add(notes);
      },
    };
  };
  try {
    await f();
  } finally {
    PostgresVecIndex.prototype.beginFullWrite = begin;
  }
  return out;
}

describe("a full pass in portions (ADR 0067)", () => {
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "taflux-full-pass-portions-"));
    cpSync(EXAMPLE, root, { recursive: true });
    const ignore = existsSync(join(root, ".gitignore")) ? readFileSync(join(root, ".gitignore"), "utf8") : "";
    writeFileSync(join(root, ".gitignore"), `${ignore}\n.taflux/\n`);
    execSync("git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init", { cwd: root });
    admin = new pg.Client({ connectionString: PG_URL });
    await admin.connect();
    const tag = Math.random().toString(36).slice(2, 8);
    const names = { local: `taflux_t_fpl_${tag}`, cloud: `taflux_t_fpc_${tag}` };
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

  it("in portions the spaces hold what a pass over every note at once writes", async () => {
    // Portions of 3 notes: the demo goes in many.
    const small = newIndexer(3);
    let afterSmall: { local: string; cloud: string };
    try {
      const portions = await portionsOf(() => small.sync());
      // The premise: several portions per space.
      expect(portions["local"]).toBeGreaterThan(3);
      expect(portions["cloud"]).toBe(portions["local"]);
      const check = await small.checkConsistency();
      expect(check.spaces.map((x) => `${x.space}: ${x.differing_notes}`)).toEqual(["local: 0", "cloud: 0"]);
      expect(check.directory?.differing_notes).toBe(0);
      afterSmall = { local: await heldBy(dbs.local), cloud: await heldBy(dbs.cloud) };
    } finally {
      await small.close();
    }
    // One portion for everything, now into databases that hold rows (the
    // indexes of the search stay, ADR 0058): the same rows.
    const one = newIndexer(1_000_000);
    try {
      const portions = await portionsOf(() => one.sync({ full: true }));
      expect(portions).toEqual({ local: 1, cloud: 1 });
      expect({ local: await heldBy(dbs.local), cloud: await heldBy(dbs.cloud) }).toEqual(afterSmall);
      // The filtering space has term counts: the comparison above compares something.
      expect(JSON.parse(afterSmall.cloud).terms.length).toBeGreaterThan(0);
      const check = await one.checkConsistency();
      expect(check.spaces.map((x) => `${x.space}: ${x.differing_notes}`)).toEqual(["local: 0", "cloud: 0"]);
      expect(check.directory?.differing_notes).toBe(0);
    } finally {
      await one.close();
    }
  }, 90_000);

  it("if the directory cannot be written, the full pass does not start and says so; the next pass does it", async () => {
    const head = execSync("git rev-parse HEAD", { cwd: root, encoding: "utf8" }).trim();
    const indexer = newIndexer(3);
    const begin = PostgresCatalog.prototype.beginFullWrite;
    PostgresCatalog.prototype.beginFullWrite = () => Promise.reject(new Error("directory: write refused (test)"));
    try {
      await expect(indexer.sync()).rejects.toThrow("directory: write refused (test)");
    } finally {
      PostgresCatalog.prototype.beginFullWrite = begin;
    }
    try {
      // Neither space was written, nor the directory.
      expect(await markerIn(dbs.local, "taflux_meta")).toBeNull();
      expect(await markerIn(dbs.cloud, "taflux_meta")).toBeNull();
      expect(await markerIn(dbs.local, "catalog.repos")).toBeNull();
      await operationalNoticesFor(root).flush();
      expect((await readOperationalNotices(root)).map((n) => n.reason)).toContain("ops_full_pass_stopped");
      await indexer.sync();
      expect(await markerIn(dbs.local, "taflux_meta")).toBe(head);
      expect(await markerIn(dbs.cloud, "taflux_meta")).toBe(head);
      const check = await indexer.checkConsistency();
      expect(check.spaces.map((x) => `${x.space}: ${x.differing_notes}`)).toEqual(["local: 0", "cloud: 0"]);
      expect(check.directory?.differing_notes).toBe(0);
    } finally {
      await indexer.close();
    }
  }, 90_000);
});
