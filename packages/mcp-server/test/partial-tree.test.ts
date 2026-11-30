import { testPgUrl } from "@taflux/retrieval/testing";
import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import pg from "pg";

import { HashingEmbedder } from "@taflux/retrieval";

import { SystemGit } from "../src/git-adapter.js";
import { NullAuditLog } from "../src/audit.js";
import { Indexer } from "../src/indexer/indexer.js";
import { GitTreeFileSystem, WHOLE_LIST_FROM } from "../src/indexer/git-tree-fs.js";

/**
 * A small pass without the list of every file (ADR 0066). Until then every
 * pass of the index service listed every file of the commit (`git ls-tree
 * -r`), which grew with the stock. Both sides:
 *  - what the view of a commit answers path by path and folder by folder is
 *    what the whole list answers;
 *  - a small pass lists no whole commit, and the consistency check over
 *    every note finds no difference; a full pass still lists it;
 *  - the spaces write at the same time up to PARALLEL_WRITE_NOTES notes the
 *    pass reads, not notes in the repository (ADR 0057 counted those).
 */

const PG_URL = testPgUrl();
const EXAMPLE = inject("kgiTree");

let root: string;
const git = (args: string) => execSync(`git ${args}`, { cwd: root, encoding: "utf8" }).trim();
const commit = (msg: string) => {
  git("add -A");
  git(`-c user.name=t -c user.email=t@t commit -qm ${JSON.stringify(msg)}`);
};

describe("the view of one commit, path by path (ADR 0066)", () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "taflux-partial-"));
    git("init -q");
    mkdirSync(join(root, "a", "b"), { recursive: true });
    mkdirSync(join(root, "c"), { recursive: true });
    writeFileSync(join(root, "a", "x.md"), "x\n");
    writeFileSync(join(root, "a", "b", "y.md"), "y\n");
    // Names that are patterns to git without --literal-pathspecs.
    writeFileSync(join(root, "c", "[z]*.md"), "z\n");
    writeFileSync(join(root, "c", "z.md"), "zz\n");
    commit("init");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("answers folders and blob ids as the whole list does, and a name with * or [ literally", async () => {
    const sha = git("rev-parse HEAD");
    const whole = new GitTreeFileSystem(new SystemGit(root), sha);
    const all = await whole.blobs();
    const part = new GitTreeFileSystem(new SystemGit(root), sha);
    expect(await part.listFiles("a")).toEqual(["a/b/y.md", "a/x.md"]);
    expect(await part.listFiles("c")).toEqual(["c/[z]*.md", "c/z.md"]);
    const asked = await part.blobsOf(["a/x.md", "c/[z]*.md", "fehlt.md"]);
    expect([...asked]).toEqual([
      ["a/x.md", all.get("a/x.md")],
      ["c/[z]*.md", all.get("c/[z]*.md")],
    ]);
    expect(await part.readFile("c/[z]*.md")).toBe("z\n");
    // The other side: the whole list when it is asked for.
    expect(await part.listFiles(".")).toEqual([...all.keys()].sort());
    expect(WHOLE_LIST_FROM).toBeGreaterThan(100);
  });
});

describe("a small pass without the list of every file (ADR 0066)", () => {
  let admin: pg.Client;
  let dbs: { local: string; cloud: string };
  const created: string[] = [];
  const urlFor = (db: string) => {
    const u = new URL(PG_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const query = async (url: string, sql: string) => {
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    try {
      await c.query(sql);
    } finally {
      await c.end();
    }
  };

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "taflux-partial-pass-"));
    cpSync(EXAMPLE, root, { recursive: true });
    const ignore = existsSync(join(root, ".gitignore")) ? readFileSync(join(root, ".gitignore"), "utf8") : "";
    writeFileSync(join(root, ".gitignore"), `${ignore}\n.taflux/\n`);
    execSync("git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init", { cwd: root });
    admin = new pg.Client({ connectionString: PG_URL });
    await admin.connect();
    const tag = Math.random().toString(36).slice(2, 8);
    const names = { local: `taflux_t_ptl_${tag}`, cloud: `taflux_t_ptc_${tag}` };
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

  /** An index service whose git counts the listings of a whole commit. */
  function newIndexer(parallelWriteNotes?: number): { indexer: Indexer; wholeLists: () => number; reset: () => void } {
    const g = new SystemGit(root);
    let n = 0;
    const treeAt = g.treeAt.bind(g);
    g.treeAt = async (sha: string) => {
      n += 1;
      return treeAt(sha);
    };
    const indexer = new Indexer({
      git: g,
      embedder: new HashingEmbedder(256),
      spaces: [
        { name: "local", url: dbs.local },
        { name: "cloud", url: dbs.cloud },
      ],
      audit: new NullAuditLog(),
      log: () => undefined,
      ...(parallelWriteNotes !== undefined ? { parallelWriteNotes } : {}),
    });
    return { indexer, wholeLists: () => n, reset: () => (n = 0) };
  }

  const someNote = () =>
    execSync("git ls-files brandschutz", { cwd: root, encoding: "utf8" })
      .split("\n")
      .filter((p) => p.endsWith(".md") && !p.endsWith("index.md"))
      .sort()[0]!;

  it("lists no whole commit after a change to one note, and writes what a full pass writes", async () => {
    const { indexer, wholeLists, reset } = newIndexer();
    try {
      await indexer.sync();
      // The other side: the first pass of the process lists everything.
      expect(wholeLists()).toBeGreaterThan(0);
      appendFileSync(join(root, someNote()), "\nEin Satz mehr.\n");
      commit("eine Notiz");
      reset();
      const r = await indexer.sync();
      expect(r.spaces.map((s) => s.mode)).toEqual(["incremental", "incremental"]);
      expect(wholeLists()).toBe(0);
      const check = await indexer.checkConsistency();
      for (const s of check.spaces) expect(s.differing_notes, s.space).toBe(0);
      expect(check.directory?.differing_notes).toBe(0);
    } finally {
      await indexer.close();
    }
  }, 300_000);

  it("takes the bundle map of the last pass, and reads it again when a manifest changes", async () => {
    const { indexer } = newIndexer();
    try {
      await indexer.sync();
      // A new bundle in a new folder: the map must know it.
      mkdirSync(join(root, "neu"), { recursive: true });
      writeFileSync(join(root, "neu", ".taflux.yaml"), "bundle_id: bnd_0e0e0e\nreaders:\n  - everyone\nmaintainers:\n  - everyone\n");
      const note = readFileSync(join(root, someNote()), "utf8");
      writeFileSync(join(root, "neu", "kopie.md"), note.replace(/sec-[0-9a-f]{6}/g, (m) => `sec-9${m.slice(5)}`));
      commit("neues Bundle");
      await indexer.sync();
      const check = await indexer.checkConsistency();
      for (const s of check.spaces) expect(s.differing_notes, s.space).toBe(0);
      expect(check.directory?.differing_notes).toBe(0);
      const c = new pg.Client({ connectionString: dbs.local });
      await c.connect();
      try {
        const rows = await c.query("SELECT DISTINCT bundle_id FROM docs WHERE file = 'neu/kopie.md' AND bundle_id = ANY($1)", [["bnd_0e0e0e"]]);
        expect(rows.rows).toEqual([{ bundle_id: "bnd_0e0e0e" }]);
      } finally {
        await c.end();
      }
    } finally {
      await indexer.close();
    }
  }, 300_000);

  it("the spaces write at the same time by the notes the pass reads, not the notes in the repository", async () => {
    // A bound below the demo's number of notes, above one changed note.
    const { indexer } = newIndexer(5);
    try {
      const first = await indexer.sync();
      expect(first.together).toBe(false);
      appendFileSync(join(root, someNote()), "\nNoch ein Satz.\n");
      commit("eine Notiz");
      const small = await indexer.sync();
      expect(small.together).toBe(true);
    } finally {
      await indexer.close();
    }
  }, 300_000);
});
