import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Tripwire: every query that reads sections from the search index keeps to
 * the readable bundles — or stands on the list below, with its reason
 * (ADR 0022, decided 2026-11-19).
 *
 * Why a test and not the database: Row-Level Security (RLS) would make
 * PostgreSQL refuse rows of bundles the asker may not read, also when a
 * query forgets the filter. It is deferred (ADR 0022,
 * docs/further_dev/rls.md): without it, a forgotten filter in a new query
 * would show a person sections of bundles in her trust space that she may
 * not read. This test turns that mistake into a red test before it ships.
 *
 * What it reads: every source file of every package (`packages/<name>/src` and
 * `packages/<name>/scripts`, TypeScript and JavaScript; not tests). Until
 * 2026-11-19 (same day, second step) it read only `postgres-index.ts` and
 * `sqlite-index.ts`; a query in another file went unseen. Every SQL text
 * that SELECTs from the section tables (`docs`; in SQLite also `fts` and
 * `vec`) must carry a bundle filter (`bundle_id … ANY` / `bundle_id … IN`,
 * or the shared `bundleCondition(…)`), or lie in a method named in
 * ALLOWED for that file. A method on the list that no longer reads without
 * a filter fails the test too, so the list cannot grow stale.
 *
 * To add a query without a filter: put its method on the list with the
 * reason why nothing of an unreadable bundle reaches the caller through
 * it. «It is only internal» is not a reason; name who filters instead.
 */

const PACKAGES = join(import.meta.dirname, "..", "..");
// Until 2026-11-20 also "retrieval/src/sqlite-index.ts", with its own list
// below; SQLite is gone (docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69).
const INDEX_FILES = [
  "retrieval/src/postgres-index.ts",
  // The directory (Teil C, Schritt 6, 2026-11-20): its tables count as
  // reading sections too (READS_SECTIONS).
  "retrieval/src/catalog.ts",
];

/** Every source file below `packages/<name>/src` and `packages/<name>/scripts`. */
function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string, rel: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (e.name === "node_modules" || e.name === "dist") continue;
        walk(join(dir, e.name), `${rel}/${e.name}`);
      } else if (/\.(?:ts|tsx|mts|js|mjs)$/.test(e.name) && !/\.d\.ts$/.test(e.name)) {
        out.push(`${rel}/${e.name}`);
      }
    }
  };
  for (const pkg of readdirSync(PACKAGES, { withFileTypes: true })) {
    if (!pkg.isDirectory()) continue;
    for (const sub of ["src", "scripts"]) {
      const dir = join(PACKAGES, pkg.name, sub);
      if (existsSync(dir)) walk(dir, `${pkg.name}/${sub}`);
    }
  }
  return out.sort();
}

/** method → why it may read without the bundle filter */
const ALLOWED: Record<string, Record<string, string>> = {
  "retrieval/src/catalog.ts": {
    sectionPlaces:
      "bundle, id and file of every section, for the index service only " +
      "(2026-11-22): it resolves edge targets `bnd_…:sec-…` in a small pass " +
      "as it did by reading every note; no tool calls it and no endpoint " +
      "gets its rows",
    sectionPlacesOf:
      "as sectionPlaces, for the ids an index service's small pass needs " +
      "(ADR 0059, 2026-11-29): bundle, id and file, never a title or text; " +
      "no tool calls it and no endpoint gets its rows",
    differingNotes:
      "the consistency check (decided 2026-11-21): every note of the " +
      "directory compared with its rows worked out anew from git, in the " +
      "index service; paths go to the service, which answers with numbers " +
      "only and logs the paths; a filtering endpoint cannot ask for it",
    pathsWithTerm:
      "paths only (Schritt 7, part 2): renaming or merging a term reads " +
      "exactly those files; a person sees only the sites they may read, " +
      "as before",
    pathsLinkingTo:
      "paths only: moving a note or listing contradictions reads exactly " +
      "the notes that point at it; reader checks stay where they were",
    pathsWithEdgesTo:
      "paths only, for the index service (ADR 0059, 2026-11-29): the notes " +
      "whose edges a small pass rewrites when an id moves; no tool calls " +
      "it and no endpoint gets its rows",
    sectionIds:
      "ids only, never a title or text: a new id must be unique in the " +
      "whole base (supersede), as reading every file gave before",
    termCounts:
      "a count per term over the whole repository, as list_vocabulary has " +
      "always given it (Schritt 7); a number, never a section or a path",
    reviewPaths:
      "paths only, of notes with a section for the review list (Schritt " +
      "7); the review list reads exactly those files, and its callers " +
      "filter by the reader circle as before (`mayReadFile`)",
    quarantinePaths:
      "paths only, of notes with a section in quarantine (Schritt 7): the " +
      "server then reads exactly those files, and the reader circle is " +
      "checked on each file as before (list_quarantine filters by " +
      "`mayReadFile`; the quota per client counts, it shows nothing)",
    blobs:
      "path and blob of every note, for the index service's comparison " +
      "with git (§8, Regel 3); it runs in the closed area, returns no " +
      "section and no title, and no tool calls it",
  },
  "retrieval/src/postgres-index.ts": {
    lookupSection:
      "returns where a section id lives, for resolving a reference; the " +
      "reader circle checks the reference at the tool boundary (ADR 0010), " +
      "and the resolver reads the section from the file, not from here",
    resolveEdges:
      "title and state of an edge's far end; precedence.ts and " +
      "relations.ts leave out every far end the asker may not read " +
      "(`mayRead`, `readerView`) and count it only (ADR 0017); since " +
      "2026-11-27 (ADR 0047, E2) also the fingerprint of both ends, a " +
      "hash that leaves the method only as the status of an exception " +
      "(docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7)",
    rowByKey:
      "fetches a row by a key that a filtered arm produced; `query` checks " +
      "the bundle of every row a second time; the counts (`touchedRows`) " +
      "run in the index service per trust space (ADR 0007, 0009 point 8)",
    stage:
      "table of contents of a file that is already a hit, so already " +
      "inside a readable bundle",
    classify:
      "classification per trust space, run by the index service; returns a " +
      "level, never a section (ADR 0007, point 7)",
    HELD_FAR_END:
      "an EXISTS test that returns no row, only whether the far end is in " +
      "this trust space",
    storedSections:
      "every stored section with its admission state, for the index " +
      "service only (decided 2026-11-20): which sections a filtering space " +
      "holds before a pass, and the nightly comparison with git " +
      "(Absicherung 2). It runs in the closed area and returns to no " +
      "endpoint; no tool calls it",
    hasSections:
      "whether `docs` holds any row at all (ADR 0059, 2026-11-29), for the " +
      "index service only: whether a space that must hold nothing still " +
      "holds rows, and whether term counts were ever stored; a yes or no, " +
      "never a row, and no tool calls it",
    isEmptyIndex:
      "whether `docs` holds any row at all, for the index service's write " +
      "only (ADR 0058, 2026-11-29): it decides whether an empty database " +
      "is loaded without its costly indexes; a yes or no that leaves " +
      "`applyChanges` as nothing, never a row, and no tool calls it",
    pruneEdgesToMissing:
      "the DELETE of edges whose ends are missing, with EXISTS tests on " +
      "docs that return no row (Absicherung 1 for edges, 2026-11-20; " +
      "Absicherung 2); called only from the index service's writes " +
      "applyChanges and purgeSections (until 2026-11-29 the statement was " +
      "in each of them)",
    holdsSection:
      "whether one section is held, for the index service checking a hit a " +
      "filtering endpoint sent (Entscheid 24, 2026-11-20); returns a yes " +
      "or no, never a row, and only to the service",
    differingFiles:
      "the consistency check (decided 2026-11-21): every row compared with " +
      "what a pass over git would write, in the index service; it returns " +
      "a count and file paths to the service, which answers the endpoint " +
      "with numbers only and logs the paths; a filtering endpoint cannot " +
      "ask for it (DeferredCounts refuses)",
  },
};

interface Finding {
  method: string;
  line: number;
  sql: string;
}

// Also a schema named by a template expression (`${x}.notes`): the
// consistency check's comparison names its tables so (found 2026-11-21).
const READS_SECTIONS =
  /\bSELECT\b[\s\S]*?\b(?:FROM|JOIN)\s+(?:docs|fts|vec|(?:catalog|\$\{[^}]+\})\.(?:notes|sections|links|section_terms))\b/i;
const HAS_FILTER =
  /bundle_id[^\n]*\b(?:ANY|IN)\b|\$\{\s*bundleCondition\(/i;
/**
 * String literals: template, double and single quotes. Single quotes were
 * not read until 2026-11-19; a query written in them went unseen.
 */
const LITERAL =
  /`(?:[^`\\]|\\[\s\S])*`|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g;
const NOT_A_METHOD = new Set([
  "if", "for", "while", "switch", "catch", "return", "function", "await",
  "map", "filter", "query", "prepare", "all", "get", "run", "push",
]);

/** The SQL texts that read sections without a filter, by method. */
export function unfilteredReads(source: string): Finding[] {
  const out: Finding[] = [];
  const literal = LITERAL;
  for (const m of source.matchAll(literal)) {
    const sql = m[0];
    if (!READS_SECTIONS.test(sql) || HAS_FILTER.test(sql)) continue;
    const before = source.slice(0, m.index);
    let method = "(top level)";
    const sig =
      /^[ \t]*(?:export\s+)?(?:private\s+|public\s+|protected\s+)?(?:static\s+)?(?:async\s+)?(?:function\s+)?([A-Za-z_]\w*)\s*\(/gm;
    for (const s of before.matchAll(sig)) {
      if (!NOT_A_METHOD.has(s[1]!)) method = s[1]!;
    }
    out.push({ method, line: before.split("\n").length, sql });
  }
  return out;
}

const FILES = sourceFiles();

describe("queries keep to the readable bundles, in every source file", () => {
  const found = FILES.flatMap((file) =>
    unfilteredReads(readFileSync(join(PACKAGES, file), "utf8")).map((f) => ({
      ...f,
      file,
    })),
  );

  it("reads the source of every package, the index files among them", () => {
    // Guards the walk itself: a path change that left the list empty or
    // without the index files would pass every other check here.
    for (const f of INDEX_FILES) expect(FILES).toContain(f);
    for (const f of Object.keys(ALLOWED)) expect(FILES).toContain(f);
    const packages = new Set(FILES.map((f) => f.split("/")[0]));
    expect([...packages].sort()).toEqual(
      expect.arrayContaining(["editor", "knowledge-store", "mcp-server", "retrieval"]),
    );
  });

  it("every query without a bundle filter is on the list, with its reason", () => {
    const strays = found
      .filter((f) => ALLOWED[f.file]?.[f.method] === undefined)
      .map((f) => `${f.file}:${f.line} in ${f.method}: ${f.sql.slice(0, 80)}`);
    expect(strays).toEqual([]);
  });

  it("every method on the list still reads without a filter (no stale entry)", () => {
    const stale = Object.entries(ALLOWED).flatMap(([file, methods]) =>
      Object.keys(methods)
        .filter((m) => !found.some((f) => f.file === file && f.method === m))
        .map((m) => `${file}: ${m}`),
    );
    expect(stale).toEqual([]);
  });

  for (const file of INDEX_FILES) {
    it(`${file}: the search itself is filtered (at least one query carries the filter)`, () => {
      const source = readFileSync(join(PACKAGES, file), "utf8");
      const filtered = [...source.matchAll(LITERAL)].filter(
        (m) => READS_SECTIONS.test(m[0]) && HAS_FILTER.test(m[0]),
      );
      expect(filtered.length).toBeGreaterThan(0);
    });
  }
});

describe("the tripwire itself", () => {
  // The counter-check: without it, a scanner that finds nothing would pass
  // every file and protect nothing.
  it("finds a new search without a filter, in the right method", () => {
    const sample = [
      "export class X {",
      "  async findAll(q: string) {",
      "    return this.pool.query(",
      "      `SELECT file, section_id FROM docs WHERE body ||| $1`,",
      "      [q],",
      "    );",
      "  }",
      "}",
    ].join("\n");
    expect(unfilteredReads(sample)).toEqual([
      expect.objectContaining({ method: "findAll", line: 4 }),
    ]);
  });

  it("lets the same search through once it keeps to the bundles", () => {
    const sample =
      "  async findAll(q: string) {\n" +
      "    return this.pool.query(`SELECT file FROM docs WHERE body ||| $1 " +
      "AND bundle_id = ANY($2::text[])`, [q, b]);\n  }";
    expect(unfilteredReads(sample)).toEqual([]);
  });

  it("finds a query in single quotes", () => {
    const sample = "  async peek() {\n    this.db.prepare('SELECT body FROM docs LIMIT 1');\n  }";
    expect(unfilteredReads(sample)).toEqual([
      expect.objectContaining({ method: "peek", line: 2 }),
    ]);
  });

  it("does not count writes", () => {
    expect(unfilteredReads('  async drop() { q("DELETE FROM docs"); }')).toEqual([]);
  });
});
