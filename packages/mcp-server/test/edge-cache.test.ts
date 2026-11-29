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
 * - after each kind of change the edge rows equal those of a full pass,
 *   while the small pass writes only the edges pointing at a section whose
 *   place changed (ADR 0054);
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

  // Rewritten 2026-11-28 (ADR 0054): until then the small pass after a new
  // note took every note's edges from the cache, and an emptied entry of
  // REISEN made its rows vanish. Now it takes only the edges pointing at a
  // section whose place changed, so the wrong entry carries one such edge:
  // the same three facts, at the place where the pass reads the cache.
  // Since ADR 0059 (2026-11-29) the pass reads the cache only for the notes
  // the directory names as pointing at such a section: the wrong link is
  // planted there too, as a wrong entry would have been written with it.
  it("a wrong entry: the small pass takes it, the consistency check finds it, «Neu einlesen» repairs rows and entry", async () => {
    const w = watchedGit();
    const indexer = newIndexer(w.git);
    const bogus = () =>
      query(dbs.local, "SELECT 1 FROM edges WHERE src_file = $1 AND dst_id = $2", [REISEN, NEW_ID]);
    try {
      await indexer.sync();
      const [first] = await query<{ id: string }>(
        dbs.local,
        "SELECT src_id AS id FROM edges WHERE src_file = $1 LIMIT 1",
        [REISEN],
      );
      // The premise: the note has a section with edges.
      expect(first?.id).toBeDefined();
      // A wrong entry: an edge from REISEN to the note about to be added,
      // which REISEN does not have.
      await query(
        dbs.local,
        `UPDATE cache.note_edges
            SET edges = edges || jsonb_build_array(jsonb_build_object(
                  'src_file', $1::text, 'src_id', $2::text, 'rel', 'betrifft',
                  'ref', jsonb_build_object('bundleId', $3::text, 'file', '', 'sectionId', $4::text),
                  'origin', 'stored', 'state', 'confirmed'))
          WHERE path = $1 AND space = 'local'`,
        [REISEN, first!.id, BRANDSCHUTZ_ID, NEW_ID],
      );
      await query(
        dbs.local,
        `INSERT INTO catalog.links (note_id, src_section_id, src_bundle_id, kind, rel, origin, dst_bundle_id, dst_section_id)
         SELECT note_id, $2, bundle_id, 'edge', 'betrifft', 'stored', $3, $4 FROM catalog.notes WHERE path = $1`,
        [REISEN, first!.id, BRANDSCHUTZ_ID, NEW_ID],
      );

      writeFileSync(join(root, NEW), newNote(NEW_ID, "Neu", [{ id: NEW_ID }]));
      commit("new");
      await indexer.sync();
      // The small pass trusts the cache: that is what makes it fast.
      expect(await bogus()).toHaveLength(1);

      // The check works everything out from the notes.
      const check = await indexer.checkConsistency();
      expect(check.spaces.find((s) => s.space === "local")?.differing_notes).toBeGreaterThan(0);

      await indexer.sync({ full: true });
      expect(await bogus()).toEqual([]);
      const entry = await query<{ e: string }>(
        dbs.local,
        "SELECT edges::text AS e FROM cache.note_edges WHERE path = $1 AND space = 'local'",
        [REISEN],
      );
      expect(entry).toHaveLength(1);
      expect(entry[0]!.e).not.toContain(NEW_ID);
    } finally {
      await indexer.close();
    }
  });

  // ADR 0054: after every kind of change the edge rows are what a full
  // pass writes (rule 1), now also after an edit that moves or removes a
  // section id. Until 2026-11-28 such an edit left the rows of other notes
  // pointing at the old place until the next pass with a new, moved or
  // removed note; steps 2 and 3 would have been red then.
  it("after each kind of change the edges equal a full pass: text, id moved, id removed, note added, renamed, removed", async () => {
    const X = "brandschutz/x-retarget.md";
    const Y = "brandschutz/y-retarget.md";
    const Y2 = "brandschutz/y-umbenannt.md";
    const Z = "brandschutz/z-retarget.md";
    const W = "brandschutz/w-retarget.md";
    const [XA, XB, YA, ZA, WA, XC] = [
      "sec-d0d0d0d0", "sec-d0d0d0d1", "sec-d0d0d0d2", "sec-d0d0d0d3", "sec-d0d0d0d4", "sec-d0d0d0d5",
    ];
    const note = (title: string, parts: [string, string][]) =>
      noteText({
        title,
        body: parts.map(([id, text]) => `## ${id} {#${id}}\n\n${text}`).join("\n\n"),
        sections: parts.map(([id]) => ({ id })),
      });
    writeFileSync(join(root, X), note("X", [[XA, "A."], [XB, "B."]]));
    writeFileSync(join(root, Y), note("Y", [[YA, "Y."]]));
    writeFileSync(
      join(root, Z),
      noteText({
        title: "Z",
        body: `## Z {#${ZA}}\n\nZ.`,
        sections: [
          {
            id: ZA,
            edges: [XA, XB, WA].map((id) => ({
              type: "betrifft",
              to: `${BRANDSCHUTZ_ID}:${id}`,
              state: "confirmed" as const,
            })),
          },
        ],
      }),
    );
    commit("retarget-setup");
    const indexer = newIndexer(new SystemGit(root));
    const dstOf = async (id: string) =>
      (
        await query<{ f: string }>(
          dbs.local,
          "SELECT dst_file AS f FROM edges WHERE src_id = $1 AND dst_id = $2",
          [ZA, id],
        )
      ).map((r) => r.f);
    const step = async (label: string) => {
      commit(label.replace(/\W+/g, "-"));
      const r = await indexer.sync();
      expect(r.spaces.map((x) => x.mode), label).not.toContain("full");
      const check = await indexer.checkConsistency();
      expect(
        check.spaces.map((x) => `${x.space}: ${x.differing_notes}`),
        label,
      ).toEqual(check.spaces.map((x) => `${x.space}: 0`));
    };
    try {
      await indexer.sync();
      expect(await dstOf(XA)).toEqual([X]);
      expect(await dstOf(WA)).toEqual([]);

      writeFileSync(join(root, X), note("X", [[XA, "A, geändert."], [XB, "B."]]));
      await step("1 text changed");
      expect(await dstOf(XA)).toEqual([X]);

      writeFileSync(join(root, X), note("X", [[XB, "B."]]));
      writeFileSync(join(root, Y), note("Y", [[YA, "Y."], [XA, "A, jetzt in Y."]]));
      await step("2 id moved to another note");
      expect(await dstOf(XA)).toEqual([Y]);

      writeFileSync(join(root, X), note("X", [[XC, "C."]]));
      await step("3 id removed");
      expect(await dstOf(XB)).toEqual([]);

      writeFileSync(join(root, W), note("W", [[WA, "W."]]));
      await step("4 note added");
      expect(await dstOf(WA)).toEqual([W]);

      git(`mv ${Y} ${Y2}`);
      await step("5 note renamed");
      expect(await dstOf(XA)).toEqual([Y2]);

      git(`rm -q ${W}`);
      await step("6 note removed");
      expect(await dstOf(WA)).toEqual([]);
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
