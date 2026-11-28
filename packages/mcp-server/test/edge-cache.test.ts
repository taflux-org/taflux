import { testPgUrl } from "@taflux/retrieval/testing";
import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import pg from "pg";

import { createHash } from "node:crypto";

import { EDGE_CACHE_FORMAT, HashingEmbedder } from "@taflux/retrieval";

import { SystemGit } from "../src/git-adapter.js";
import { NullAuditLog } from "../src/audit.js";
import { Indexer } from "../src/indexer/indexer.js";
import { isKnowledgeFile } from "../src/operations/notes.js";
import { noteText } from "./helpers.js";

/**
 * The edges of every note in `cache.note_edges` (ADR 0053, decided
 * 2026-11-28). Until then a small pass after a new, moved or removed note
 * read and parsed every note of the repository again, each with its own
 * `git show` (95 s per new note at 10 000 notes). What these tests hold:
 *
 * - after a new note the pass reads that note only, and the edges it
 *   writes are the ones a full pass writes, for the whole demo;
 * - the entries of the demo have a fixed fingerprint per
 *   `EDGE_CACHE_FORMAT` (`ENTRIES_OF_FORMAT`): the tripwire for the format
 *   number. Code that changes what an entry holds turns it red, and the
 *   remedy is to raise the number, not to change the fingerprint: entries
 *   in a database made by the old code would otherwise count;
 * - an edge whose far end did not exist comes back when the far end is
 *   added, though its note is not read (why the pass still needs every
 *   note's edges, not only those pointing at the changed note);
 * - a wrong entry is taken by the small pass, found by the consistency
 *   check (which never reads the cache) and repaired by «Neu einlesen»,
 *   entry included;
 * - after a full pass only the entries of the current texts remain.
 *
 * Every test gets two fresh databases, one per trust space of the demo
 * (`local`, the most closed; `cloud`), and a copy of the demo
 * «Ingenieurbüro», as in indexer.test.ts.
 */

/**
 * The fingerprint of the demo's entries, per format (ADR 0053). Red here
 * means: what an entry holds for the same note has changed. Then raise
 * `EDGE_CACHE_FORMAT` (packages/retrieval/src/edge-cache.ts) and add the
 * new fingerprint under the new number. Never change the fingerprint of a
 * number already there: a database filled by the old code would keep its
 * old entries and give their edges.
 */
const ENTRIES_OF_FORMAT: Record<number, string> = {
  1: "e711345c1e72e020c94e678ac62ade6e9a932011f21e23a56b67265291850760",
};

const PG_URL = testPgUrl();
const EXAMPLE = inject("kgiTree");
const BRANDSCHUTZ_ID = "bnd_1c0004";
/** A note of the demo with sections, readable without sign-in. */
const REISEN = "brandschutz/entrauchung.md";
const NEW = "brandschutz/neu-cache.md";
const NEW_ID = "sec-c0c0c0c0";
const LINKING = "brandschutz/verweis-cache.md";
const LINKING_ID = "sec-c0c0c0c1";

let root: string;
let dbs: { local: string; cloud: string };
let admin: pg.Client;
const created: string[] = [];

function urlFor(db: string): string {
  const u = new URL(PG_URL!);
  u.pathname = `/${db}`;
  return u.toString();
}

async function query<T = Record<string, unknown>>(
  url: string,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows as T[];
  } finally {
    await c.end();
  }
}

const git = (args: string) =>
  execSync(`git ${args}`, { cwd: root, encoding: "utf8" }).trim();
const commit = (msg: string) => {
  git("add -A");
  git(`-c user.name=t -c user.email=t@t commit -qm ${msg}`);
};

/**
 * A SystemGit that notes every file it is asked to read (`show`,
 * `showMany`); the knowledge files among them tell which notes a pass read.
 */
function watchedGit(): { git: SystemGit; read: () => string[]; reset: () => void } {
  const g = new SystemGit(root);
  const asked: string[] = [];
  const show = g.show.bind(g);
  const showMany = g.showMany.bind(g);
  g.show = async (sha: string, path: string) => {
    asked.push(path);
    return show(sha, path);
  };
  g.showMany = async (sha: string, paths: readonly string[]) => {
    asked.push(...paths);
    return showMany(sha, paths);
  };
  return {
    git: g,
    read: () => [...new Set(asked.filter(isKnowledgeFile))].sort(),
    reset: () => {
      asked.length = 0;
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

/** The edge rows of a database, comparable (without the row id). */
const edgesOf = async (url: string) =>
  (
    await query<{ r: string }>(
      url,
      "SELECT (to_jsonb(e) - 'id')::text AS r FROM edges e ORDER BY 1",
    )
  ).map((x) => x.r);

const edgeCount = async (url: string, srcFile: string) =>
  Number(
    (
      await query<{ n: string }>(
        url,
        "SELECT count(*)::text AS n FROM edges WHERE src_file = $1",
        [srcFile],
      )
    )[0]!.n,
  );

const newNote = (id: string, title: string, sections: Parameters<typeof noteText>[0]["sections"]) =>
  noteText({ title, body: `## ${title} {#${id}}\n\nText.`, sections });

describe("edge cache of the index service (ADR 0053)", () => {
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "taflux-edge-cache-"));
    cpSync(EXAMPLE, root, { recursive: true });
    const ignore = existsSync(join(root, ".gitignore"))
      ? readFileSync(join(root, ".gitignore"), "utf8")
      : "";
    writeFileSync(join(root, ".gitignore"), `${ignore}\n.taflux/\n`);
    execSync(
      "git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init",
      { cwd: root },
    );
    admin = new pg.Client({ connectionString: PG_URL });
    await admin.connect();
    const tag = Math.random().toString(36).slice(2, 8);
    const names = {
      local: `taflux_t_ecl_${tag}`,
      cloud: `taflux_t_ecc_${tag}`,
    };
    for (const n of Object.values(names)) {
      await admin.query(`CREATE DATABASE ${n}`);
      created.push(n);
      await query(urlFor(n), "CREATE EXTENSION IF NOT EXISTS vector");
      await query(urlFor(n), "CREATE EXTENSION IF NOT EXISTS pg_search");
    }
    dbs = { local: urlFor(names.local), cloud: urlFor(names.cloud) };
  });

  afterEach(async () => {
    for (const n of created.splice(0)) {
      await admin.query(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`);
    }
    await admin.end();
    rmSync(root, { recursive: true, force: true });
  });

  it("the demo's entries have the fingerprint recorded for EDGE_CACHE_FORMAT", async () => {
    const indexer = newIndexer(new SystemGit(root));
    try {
      await indexer.sync();
      const rows = await query<{ path: string; edges: string }>(
        dbs.local,
        "SELECT path, edges::text AS edges FROM cache.note_edges WHERE space = 'local' ORDER BY path",
      );
      // The premise: entries with edges, so the fingerprint says something.
      expect(rows.length).toBeGreaterThan(10);
      expect(rows.some((r) => r.edges !== "[]")).toBe(true);
      const fingerprint = createHash("sha256")
        .update(rows.map((r) => `${r.path}\u0000${r.edges}`).join("\n"))
        .digest("hex");
      expect(fingerprint, `EDGE_CACHE_FORMAT ${EDGE_CACHE_FORMAT}`).toBe(
        ENTRIES_OF_FORMAT[EDGE_CACHE_FORMAT],
      );
    } finally {
      await indexer.close();
    }
  });

  it("after a new note only that note is read; the edges of all others come from the cache and are those of a full pass", async () => {
    const w = watchedGit();
    const indexer = newIndexer(w.git);
    try {
      await indexer.sync();
      // The premise: the first pass filled the cache.
      const rows = await query<{ n: string }>(
        dbs.local,
        "SELECT count(*)::text AS n FROM cache.note_edges",
      );
      expect(Number(rows[0]!.n)).toBeGreaterThan(0);

      writeFileSync(join(root, NEW), newNote(NEW_ID, "Neu", [{ id: NEW_ID }]));
      commit("new");
      w.reset();
      const small = await indexer.sync();
      expect(
        small.spaces.filter((s) => s.mode !== "write_only").map((s) => s.mode),
      ).not.toContain("full");
      // The fast side: no other note was read. Until 2026-11-28 every one.
      expect(w.read()).toEqual([NEW]);
      const stepwise = { local: await edgesOf(dbs.local), cloud: await edgesOf(dbs.cloud) };
      expect(stepwise.local.length).toBeGreaterThan(0);

      // The right side: what a full pass writes from the notes themselves.
      await indexer.sync({ full: true });
      expect(await edgesOf(dbs.local)).toEqual(stepwise.local);
      expect(await edgesOf(dbs.cloud)).toEqual(stepwise.cloud);
    } finally {
      await indexer.close();
    }
  });

  it("an edge to a section not yet there comes back when the section is added, without reading the note it starts in", async () => {
    const w = watchedGit();
    const indexer = newIndexer(w.git);
    try {
      writeFileSync(
        join(root, LINKING),
        newNote(LINKING_ID, "Verweis", [
          {
            id: LINKING_ID,
            edges: [{ type: "betrifft", to: `${BRANDSCHUTZ_ID}:${NEW_ID}`, state: "confirmed" }],
          },
        ]),
      );
      commit("linking");
      await indexer.sync();
      const toNew = () =>
        query(dbs.local, "SELECT dst_file FROM edges WHERE src_id = $1 AND dst_id = $2", [
          LINKING_ID,
          NEW_ID,
        ]);
      // The premise: dangling, so not stored.
      expect(await toNew()).toEqual([]);

      writeFileSync(join(root, NEW), newNote(NEW_ID, "Neu", [{ id: NEW_ID }]));
      commit("target");
      w.reset();
      await indexer.sync();
      expect(w.read()).toEqual([NEW]);
      expect(await toNew()).toEqual([{ dst_file: NEW }]);
    } finally {
      await indexer.close();
    }
  });

  it("a wrong entry: the small pass takes it, the consistency check finds it, «Neu einlesen» repairs rows and entry", async () => {
    const w = watchedGit();
    const indexer = newIndexer(w.git);
    try {
      await indexer.sync();
      const before = await edgeCount(dbs.local, REISEN);
      // The premise: the note has edges, so an empty entry is wrong.
      expect(before).toBeGreaterThan(0);
      await query(
        dbs.local,
        "UPDATE cache.note_edges SET edges = '[]'::jsonb WHERE path = $1 AND space = 'local'",
        [REISEN],
      );

      writeFileSync(join(root, NEW), newNote(NEW_ID, "Neu", [{ id: NEW_ID }]));
      commit("new");
      await indexer.sync();
      // The small pass trusts the cache: that is what makes it fast.
      expect(await edgeCount(dbs.local, REISEN)).toBe(0);

      // The check works everything out from the notes.
      const check = await indexer.checkConsistency();
      expect(check.spaces.find((s) => s.space === "local")?.differing_notes).toBeGreaterThan(0);

      await indexer.sync({ full: true });
      expect(await edgeCount(dbs.local, REISEN)).toBe(before);
      const entry = await query<{ n: number }>(
        dbs.local,
        "SELECT jsonb_array_length(edges) AS n FROM cache.note_edges WHERE path = $1 AND space = 'local'",
        [REISEN],
      );
      expect(entry).toHaveLength(1);
      expect(entry[0]!.n).toBeGreaterThan(0);
    } finally {
      await indexer.close();
    }
  });

  it("after a full pass only the entries of the texts the repository holds remain", async () => {
    const w = watchedGit();
    const indexer = newIndexer(w.git);
    const entries = async () =>
      Number(
        (
          await query<{ n: string }>(
            dbs.local,
            "SELECT count(*)::text AS n FROM cache.note_edges WHERE path = $1 AND space = 'local'",
            [REISEN],
          )
        )[0]!.n,
      );
    try {
      await indexer.sync();
      expect(await entries()).toBe(1);
      const text = readFileSync(join(root, REISEN), "utf8");
      writeFileSync(
        join(root, REISEN),
        text.replace(/\n\n([^\n#][^\n]*)/, "\n\n$1 Ergänzt für den Cache."),
      );
      commit("changed");
      await indexer.sync();
      // The old text's entry and the new one's.
      expect(await entries()).toBe(2);
      await indexer.sync({ full: true });
      expect(await entries()).toBe(1);
    } finally {
      await indexer.close();
    }
  });
});
