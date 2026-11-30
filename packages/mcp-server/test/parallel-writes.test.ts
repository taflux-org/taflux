import { testPgUrl } from "@taflux/retrieval/testing";
import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import pg from "pg";

import { HashingEmbedder, PostgresVecIndex } from "@taflux/retrieval";

import { SystemGit } from "../src/git-adapter.js";
import { NullAuditLog } from "../src/audit.js";
import { Indexer } from "../src/indexer/indexer.js";

/**
 * The spaces and the directory write at the same time (ADR 0057, decided
 * 2026-11-29); each space in its own transaction, as before. Decided with
 * it: a space whose writing fails does not stop the others. They and the
 * directory finish, the pass fails with that error, and the next pass
 * writes the failed space (its marker stayed). Until then the spaces after
 * the failed one were not written at all.
 *
 * Both sides: the failed space is not written (its marker stays, the
 * error reaches the caller), and the other space and the directory are
 * (their markers move); the next pass then brings the failed one up too,
 * and the consistency check finds no difference.
 *
 * And the bound (`PARALLEL_WRITE_NOTES`): below it the spaces write at the
 * same time, above it one after another, as before — the rows of every
 * space are held until they write, which costs memory with large
 * repositories. Since ADR 0067 the bound holds for every pass but a full
 * one: a full pass writes in portions, every space at the same time.
 *
 * Rewritten 2026-11-30 (ADR 0067): the first pass into empty databases is
 * a full pass and no longer calls `applyChanges`. The failing space now
 * fails where both ways write its sections (`insertRows`), in the second
 * portion, so a space that had written part of its rows is shown to roll
 * back; the bound is shown with «Neu einlesen» for every bundle (a small
 * pass that reads every note) instead of «Index neu bauen».
 */

const PG_URL = testPgUrl();
const EXAMPLE = inject("kgiTree");

let root: string;
let dbs: { local: string; cloud: string };
let admin: pg.Client;
const created: string[] = [];

function newIndexer(parallelWriteNotes?: number, portionNotes?: number): Indexer {
  return new Indexer({
    git: new SystemGit(root),
    embedder: new HashingEmbedder(256),
    spaces: [
      { name: "local", url: dbs.local },
      { name: "cloud", url: dbs.cloud },
    ],
    audit: new NullAuditLog(),
    log: () => undefined,
    ...(parallelWriteNotes !== undefined ? { parallelWriteNotes } : {}),
    ...(portionNotes !== undefined ? { portionNotes } : {}),
  });
}

/** When each space's write began and ended, in order of the calls. */
async function writeTimes(f: () => Promise<unknown>): Promise<{ db: string; from: number; to: number }[]> {
  const out: { db: string; from: number; to: number }[] = [];
  const apply = PostgresVecIndex.prototype.applyChanges;
  PostgresVecIndex.prototype.applyChanges = async function (this: PostgresVecIndex, ...a: Parameters<typeof apply>) {
    const db = (this as unknown as { pool: { options: { connectionString: string } } }).pool.options.connectionString === dbs.local ? "local" : "cloud";
    const from = performance.now();
    try {
      return await apply.apply(this, a);
    } finally {
      out.push({ db, from, to: performance.now() });
    }
  };
  try {
    await f();
  } finally {
    PostgresVecIndex.prototype.applyChanges = apply;
  }
  return out;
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

describe("spaces and directory write at the same time (ADR 0057)", () => {
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "taflux-parallel-writes-"));
    cpSync(EXAMPLE, root, { recursive: true });
    const ignore = existsSync(join(root, ".gitignore")) ? readFileSync(join(root, ".gitignore"), "utf8") : "";
    writeFileSync(join(root, ".gitignore"), `${ignore}\n.taflux/\n`);
    execSync("git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init", { cwd: root });
    admin = new pg.Client({ connectionString: PG_URL });
    await admin.connect();
    const tag = Math.random().toString(36).slice(2, 8);
    const names = { local: `taflux_t_pwl_${tag}`, cloud: `taflux_t_pwc_${tag}` };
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

  it("a space that fails to write stops neither the other space nor the directory; the next pass writes it", async () => {
    // Portions of 3 notes (ADR 0067): the failure comes after a portion was written.
    const indexer = newIndexer(undefined, 3);
    const head = execSync("git rev-parse HEAD", { cwd: root, encoding: "utf8" }).trim();
    const marker = (url: string) => markerIn(url, "taflux_meta");
    // The most closed space (written first before ADR 0057) fails, in its
    // second portion.
    const proto = PostgresVecIndex.prototype as unknown as { insertRows: (...a: unknown[]) => Promise<void> };
    const insert = proto.insertRows;
    let localCalls = 0;
    proto.insertRows = function (this: PostgresVecIndex, ...a: unknown[]) {
      if ((this as unknown as { pool: { options: { connectionString: string } } }).pool.options.connectionString === dbs.local) {
        localCalls += 1;
        if (localCalls === 2) return Promise.reject(new Error("local: write refused (test)"));
      }
      return insert.apply(this, a);
    };
    try {
      await expect(indexer.sync()).rejects.toThrow("local: write refused (test)");
    } finally {
      proto.insertRows = insert;
    }
    expect(await marker(dbs.local)).toBeNull();
    // Rolled back: not even the first portion stayed.
    expect(await query(dbs.local, "SELECT count(*)::int AS n FROM docs")).toEqual([{ n: 0 }]);
    expect(await marker(dbs.cloud)).toBe(head);
    expect(await markerIn(dbs.local, "catalog.repos")).toBe(head);
    try {
      await indexer.sync();
      expect(await marker(dbs.local)).toBe(head);
      const check = await indexer.checkConsistency();
      expect(check.spaces.map((x) => `${x.space}: ${x.differing_notes}`)).toEqual(["local: 0", "cloud: 0"]);
      expect(check.directory?.differing_notes).toBe(0);
    } finally {
      await indexer.close();
    }
  }, 60_000);

  it("below the bound the spaces write at the same time, above it one after another", async () => {
    const at = (times: { db: string; from: number; to: number }[], db: string) => times.find((x) => x.db === db)!;
    const together = newIndexer();
    let times: Awaited<ReturnType<typeof writeTimes>>;
    let bundles: string[];
    try {
      // The first pass is a full one, in portions (ADR 0067).
      await together.sync();
      // «Neu einlesen» for every bundle: a small pass that reads every note.
      bundles = (await together.checkUnits()).map((u) => u.bundle_id).filter((b) => b !== "");
      expect(bundles.length).toBeGreaterThan(0);
      times = await writeTimes(() => together.sync({ bundles }));
    } finally {
      await together.close();
    }
    // The demo is below the bound: cloud begins before local has ended.
    expect(at(times, "cloud").from).toBeLessThan(at(times, "local").to);

    // The same, now with the bound at 0.
    const apart = newIndexer(0);
    try {
      times = await writeTimes(() => apart.sync({ bundles }));
      // Above the bound: local has ended before cloud begins.
      expect(at(times, "local").to).toBeLessThanOrEqual(at(times, "cloud").from);
      const check = await apart.checkConsistency();
      expect(check.spaces.map((x) => `${x.space}: ${x.differing_notes}`)).toEqual(["local: 0", "cloud: 0"]);
      expect(check.directory?.differing_notes).toBe(0);
    } finally {
      await apart.close();
    }
  }, 60_000);
});
