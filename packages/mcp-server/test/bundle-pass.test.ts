import { testPgUrl } from "@taflux/retrieval/testing";
import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import pg from "pg";

import { HashingEmbedder } from "@taflux/retrieval";
import { newBundleId, parseManifest, serializeManifest, type BundleManifest } from "@taflux/knowledge-store";

import { SystemGit } from "../src/git-adapter.js";
import { NullAuditLog } from "../src/audit.js";
import { Indexer } from "../src/indexer/indexer.js";
import { isKnowledgeFile } from "../src/operations/notes.js";
import { noteText } from "./helpers.js";

/**
 * The pass for one bundle after a changed manifest (ADR 0055, decided
 * 2026-11-29). Until then any change to any `.taflux.yaml` made the index
 * service read every note of every bundle again: 631 s at 100 000 notes,
 * also for a new bundle in an empty folder.
 *
 * Both sides, after each kind of manifest change:
 *  - the useful side: the pass reads from git only the notes of the bundle
 *    whose manifest changed (the edges of the others come from the edge
 *    cache, whose key holds only the note's own manifest);
 *  - the safe side: the consistency check (ADR 0027), which works out what
 *    a full pass would write, finds no differing note in any space nor in
 *    the directory.
 * And the edge across bundles the demo has: a confirmed «ausnahme_von»
 * from another bundle names `bnd_1c0004:sec-bf08bd` in `brandschutz/`. It
 * goes with a new `bundle_id` and comes back with the old one, though the
 * note it starts in is not read.
 *
 * And the pass reads the notes with one git process (`showMany`), never one
 * `git show` per note: until 2026-11-29 a small pass read each changed note
 * on its own, 91 of 140 s for a bundle of 10 000 notes (wegwerf
 * measurement); `idsWhosePlaceChanged` and the term counts of a filtering
 * space read the texts before the commit the same way.
 *
 * A bundle inside another (committed past taflux) still reads everything:
 * the pass for one bundle relies on every note being in at most one.
 *
 * Two fresh databases per test (`local`, the most closed; `cloud`) and a
 * copy of the demo «Ingenieurbüro», as in edge-cache.test.ts.
 */

const PG_URL = testPgUrl();
const EXAMPLE = inject("kgiTree");
const X = "brandschutz";
const X_MANIFEST = `${X}/.taflux.yaml`;
/** The edge across bundles into X (see above). */
const ACROSS = { src_id: "sec-513b6f", dst_id: "sec-bf08bd" };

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

/**
 * A SystemGit that notes every knowledge file it is asked to read, and
 * which of them one by one (`show`).
 */
function watchedGit(): { git: SystemGit; read: () => string[]; oneByOne: () => string[]; reset: () => void } {
  const g = new SystemGit(root);
  const asked: string[] = [];
  const single: string[] = [];
  const show = g.show.bind(g);
  const showMany = g.showMany.bind(g);
  g.show = async (sha: string, path: string) => {
    asked.push(path);
    single.push(path);
    return show(sha, path);
  };
  g.showMany = async (sha: string, paths: readonly string[]) => {
    asked.push(...paths);
    return showMany(sha, paths);
  };
  return {
    git: g,
    read: () => [...new Set(asked.filter(isKnowledgeFile))].sort(),
    oneByOne: () => [...new Set(single.filter(isKnowledgeFile))].sort(),
    reset: () => {
      asked.length = 0;
      single.length = 0;
    },
  };
}

function newIndexer(g: SystemGit): Indexer {
  return new Indexer({
    git: g,
    embedder: new HashingEmbedder(256),
    spaces: [
      { name: "local", url: dbs.local },
      { name: "cloud", url: dbs.cloud },
    ],
    audit: new NullAuditLog(),
    log: () => undefined,
  });
}

function editManifest(path: string, change: (m: BundleManifest) => BundleManifest): void {
  const text = readFileSync(join(root, path), "utf8");
  const m = parseManifest(text);
  if (!m) throw new Error(`${path}: no manifest`);
  writeFileSync(join(root, path), serializeManifest(change(m), text));
}

/** The files the edge across bundles starts in and points at, in `local`. */
const across = (url = dbs.local) =>
  query<{ src_file: string; dst_file: string }>(
    url,
    "SELECT src_file, dst_file FROM edges WHERE src_id = $1 AND dst_id = $2",
    [ACROSS.src_id, ACROSS.dst_id],
  );

describe("the pass for one bundle after a changed manifest (ADR 0055)", () => {
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "taflux-bundle-pass-"));
    cpSync(EXAMPLE, root, { recursive: true });
    const ignore = existsSync(join(root, ".gitignore")) ? readFileSync(join(root, ".gitignore"), "utf8") : "";
    writeFileSync(join(root, ".gitignore"), `${ignore}\n.taflux/\n`);
    execSync("git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init", { cwd: root });
    admin = new pg.Client({ connectionString: PG_URL });
    await admin.connect();
    const tag = Math.random().toString(36).slice(2, 8);
    const names = { local: `taflux_t_bpl_${tag}`, cloud: `taflux_t_bpc_${tag}` };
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

  it("after each kind of manifest change only that bundle's notes are read, and the consistency check finds no difference", async () => {
    const w = watchedGit();
    const indexer = newIndexer(w.git);
    /**
     * Commits, runs the pass, checks both sides. `within`: the folders
     * whose notes the pass may read. Returns what it read.
     */
    const step = async (label: string, within: string[], mode: "small" | "full" = "small") => {
      commit(label);
      w.reset();
      const r = await indexer.sync();
      const read = w.read();
      const oneByOne = w.oneByOne();
      const modes = r.spaces.map((x) => x.mode);
      if (mode === "small") expect(modes, label).not.toContain("full");
      else expect(modes, label).toEqual(["full", "full"]);
      if (mode === "small") {
        expect(
          read.filter((p) => !within.some((d) => p.startsWith(`${d}/`))),
          `${label}: notes read outside ${within.join(", ")}`,
        ).toEqual([]);
        expect(oneByOne, `${label}: notes read one by one with git show`).toEqual([]);
      }
      const check = await indexer.checkConsistency();
      expect(check.spaces.map((x) => `${x.space}: ${x.differing_notes}`), label).toEqual(
        check.spaces.map((x) => `${x.space}: 0`),
      );
      expect(check.directory?.differing_notes, `${label}: directory`).toBe(0);
      return read;
    };
    try {
      await indexer.sync();
      // The premise: the edge across bundles is there, from a note outside X.
      const [edge] = await across();
      expect(edge?.dst_file.startsWith(`${X}/`)).toBe(true);
      expect(edge!.src_file.startsWith(`${X}/`)).toBe(false);
      const oldId = parseManifest(readFileSync(join(root, X_MANIFEST), "utf8"))!.bundle_id;

      // 1. Readers and roles only: the pass for X, no row changes.
      editManifest(X_MANIFEST, (m) => ({ ...m, readers: ["sicherheit"], four_eyes: !m.four_eyes }));
      const read1 = await step("1 readers and roles", [X]);
      // The premise of «only X»: X itself was read.
      expect(read1.length).toBeGreaterThan(0);

      // 2. A new bundle_id: the edge across, written with the old id, goes.
      editManifest(X_MANIFEST, (m) => ({ ...m, bundle_id: newBundleId() }));
      await step("2 new bundle_id", [X]);
      expect(await across()).toEqual([]);
      expect(await across(dbs.cloud)).toEqual([]);

      // 3. The old bundle_id again: the edge comes back, though the note it
      //    starts in is not read (its edges come from the cache).
      editManifest(X_MANIFEST, (m) => ({ ...m, bundle_id: oldId }));
      const read3 = await step("3 old bundle_id again", [X]);
      expect(await across()).toEqual([edge]);
      expect(read3).not.toContain(edge!.src_file);

      // 4. A new bundle in an empty folder: no note is read.
      mkdirSync(join(root, "neu"));
      writeFileSync(
        join(root, "neu/.taflux.yaml"),
        serializeManifest({ bundle_id: newBundleId(), readers: ["everyone"] }),
      );
      expect(await step("4 new bundle, empty folder", [])).toEqual([]);

      // 5. A note in the new bundle (an ordinary small pass), then its
      //    manifest removed: the note is in no bundle any more.
      writeFileSync(
        join(root, "neu/notiz.md"),
        noteText({ title: "Neu", body: "## Neu {#sec-e0e0e0e0}\n\nText.", sections: [{ id: "sec-e0e0e0e0" }] }),
      );
      await step("5a note in the new bundle", ["neu"]);
      git("rm -q neu/.taflux.yaml");
      await step("5b manifest removed", ["neu"]);

      // 6. X's folder moved: its notes are renamed; the edge across, which
      //    names X by bundle_id, follows to the new place.
      git(`mv ${X} ${X}-verschoben`);
      await step("6 folder moved", [X, `${X}-verschoben`]);
      expect((await across()).map((e) => e.dst_file)).toEqual([
        edge!.dst_file.replace(`${X}/`, `${X}-verschoben/`),
      ]);

      // 7. A bundle inside another, committed past taflux: everything.
      mkdirSync(join(root, `${X}-verschoben/innen`));
      writeFileSync(
        join(root, `${X}-verschoben/innen/.taflux.yaml`),
        serializeManifest({ bundle_id: newBundleId(), readers: ["everyone"] }),
      );
      await step("7 bundle inside a bundle", [], "full");
    } finally {
      await indexer.close();
    }
  }, 120_000);
});
