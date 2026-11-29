import { testPgUrl } from "@taflux/retrieval/testing";
import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import pg from "pg";

import { HashingEmbedder } from "@taflux/retrieval";

import { SystemGit } from "../src/git-adapter.js";
import { NullAuditLog } from "../src/audit.js";
import { Indexer } from "../src/indexer/indexer.js";
import { NotePool } from "../src/indexer/note-pool.js";

/**
 * The work per note in worker threads (ADR 0056, decided 2026-11-29), the
 * minimum for CI (user, 2026-11-29; the thorough comparison with thousands
 * of notes was a throwaway test). The workers come from the built file
 * (`dist/indexer/note-worker.js`, made by `pnpm build`); every other test
 * works the notes out in the test process.
 *
 * Both sides: the pass did go through the workers (the premise), and what
 * they wrote is what the main process works out — the consistency check of
 * a second index service without workers finds no differing note in any
 * space nor in the directory.
 */

const PG_URL = testPgUrl();
const EXAMPLE = inject("kgiTree");
const WORKER = new URL("../dist/indexer/note-worker.js", import.meta.url);

let root: string;
let dbs: { local: string; cloud: string };
let admin: pg.Client;
const created: string[] = [];

function urlFor(db: string): string {
  const u = new URL(PG_URL!);
  u.pathname = `/${db}`;
  return u.toString();
}

async function query(url: string, sql: string): Promise<void> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query(sql);
  } finally {
    await c.end();
  }
}

function newIndexer(noteWorkers: { script: URL | null; count: number; threshold: number }): Indexer {
  return new Indexer({
    git: new SystemGit(root),
    embedder: new HashingEmbedder(256),
    spaces: [
      { name: "local", url: dbs.local },
      { name: "cloud", url: dbs.cloud },
    ],
    audit: new NullAuditLog(),
    log: () => undefined,
    noteWorkers,
  });
}

describe("worker threads for the work per note (ADR 0056)", () => {
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "taflux-note-workers-"));
    cpSync(EXAMPLE, root, { recursive: true });
    const ignore = existsSync(join(root, ".gitignore")) ? readFileSync(join(root, ".gitignore"), "utf8") : "";
    writeFileSync(join(root, ".gitignore"), `${ignore}\n.taflux/\n`);
    execSync("git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init", { cwd: root });
    admin = new pg.Client({ connectionString: PG_URL });
    await admin.connect();
    const tag = Math.random().toString(36).slice(2, 8);
    const names = { local: `taflux_t_nwl_${tag}`, cloud: `taflux_t_nwc_${tag}` };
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

  it("a full pass through the workers writes what the main process works out", async () => {
    expect(existsSync(WORKER), "dist/indexer/note-worker.js: run `pnpm build` first").toBe(true);
    let jobs = 0;
    const run = NotePool.prototype.run;
    NotePool.prototype.run = function (this: NotePool, ...a: Parameters<NotePool["run"]>) {
      jobs += a[0].length;
      return run.apply(this, a);
    };
    const withWorkers = newIndexer({ script: WORKER, count: 2, threshold: 0 });
    try {
      await withWorkers.sync();
    } finally {
      NotePool.prototype.run = run;
      await withWorkers.close();
    }
    // The premise: the notes went through the workers.
    expect(jobs).toBeGreaterThan(10);
    const without = newIndexer({ script: null, count: 0, threshold: 0 });
    try {
      const check = await without.checkConsistency();
      expect(check.spaces.map((x) => `${x.space}: ${x.differing_notes}`)).toEqual(
        check.spaces.map((x) => `${x.space}: 0`),
      );
      expect(check.directory?.differing_notes).toBe(0);
    } finally {
      await without.close();
    }
  }, 60_000);
});
