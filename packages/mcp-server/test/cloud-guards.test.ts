import { describe, it, expect, beforeEach, afterEach } from "vitest";
import pg from "pg";

import { HashingEmbedder, PostgresVecIndex, entriesForNote } from "@taflux/retrieval";
import { noteStateOf, parseDocument } from "@taflux/knowledge-store";
import {
  freshTestDatabase,
  type TestDatabase,
} from "@taflux/retrieval/testing";

import { confirmedBy, makeBundle, noteText, type Bundle } from "./helpers.js";
import { Indexer } from "../src/indexer/indexer.js";
import { SystemGit } from "../src/git-adapter.js";
import { NullAuditLog } from "../src/audit.js";
import { readView } from "../src/operations/notes.js";

/**
 * The two safeguards for the database of a filtering trust space (step 12
 * of docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-191c58d; decided 2026-11-19,
 * edges added by Entscheid 22 on 2026-11-20).
 *
 *  - Absicherung 1: a second, independently written check right before a
 *    row goes into the database (`cloudRowRefusal`), and no edge one of
 *    whose ends the database does not hold.
 *  - Absicherung 2: the nightly comparison of every row with git.
 *
 * The fixture forces what the demo lacks (measured 2026-11-20): an edge
 * from a section the cloud admits to one it does not. Until 2026-11-20 the
 * index service stored such an edge in the cloud database and only hid it
 * when reading, so the database named the secret section's id.
 */

const FILE = "richtlinien/spesen.md";
const OPEN_TEXT = "Reisekosten werden gegen Beleg erstattet.";
const SECRET_TEXT = "Die Pauschale der Geschäftsleitung beträgt 900 Franken.";
const OPEN = "sec-a10001";
const SECRET = "sec-b20002";
/**
 * A second note that refers to the secret section in its text, and does
 * not change when the secret section's level does: the case where an edge
 * has to come back without its own note being read again.
 */
const OTHER_FILE = "richtlinien/verweis.md";
const OTHER = "sec-c30003";
const OTHER_TEXT = `Siehe auch [die Pauschale](richtlinien/spesen.md#${SECRET}).`;
const OTHER_NOTE = noteText({
  title: "Verweis",
  body: `## Verweis {#${OTHER}}\n\n${OTHER_TEXT}`,
  sections: [
    {
      id: OTHER,
      classification: "public",
      classification_confirmed_at: "2026-05-01T09:00:00Z",
      verified: [confirmedBy(OTHER_TEXT)],
    },
  ],
});

const POLICY = `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
  - name: cloud
    max_classification: internal
    cloud_access: read_write
---

## Trust spaces
`;

/** The note, with the second section at `level` (confirmed by a human). */
function note(level: "secret" | "internal"): string {
  return noteText({
    title: "Spesen",
    body:
      `## Regel {#${OPEN}}\n\n${OPEN_TEXT}\n\n` +
      `## Pauschale {#${SECRET}}\n\n${SECRET_TEXT}`,
    sections: [
      {
        id: OPEN,
        classification: "public",
        classification_confirmed_at: "2026-05-01T09:00:00Z",
        verified: [confirmedBy(OPEN_TEXT)],
        edges: [{ type: "see_also", to: SECRET, state: "confirmed" }],
      },
      {
        id: SECRET,
        classification: level,
        classification_confirmed_at: "2026-05-01T09:00:00Z",
        verified: [confirmedBy(SECRET_TEXT)],
      },
    ],
  });
}

let bundle: Bundle;
let local: TestDatabase;
let cloud: TestDatabase;
let lines: string[];

function newIndexer(
  opts: { breakFirstFilterForTest?: boolean; git?: SystemGit } = {},
): Indexer {
  return new Indexer({
    git: new SystemGit(bundle.root),
    embedder: new HashingEmbedder(64),
    spaces: [
      { name: "local", url: local.url },
      { name: "cloud", url: cloud.url },
    ],
    audit: new NullAuditLog(),
    log: (l) => lines.push(l),
    ...opts,
  });
}

async function rows<T>(url: string, sql: string): Promise<T[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query(sql)).rows as T[];
  } finally {
    await c.end();
  }
}

const sectionIds = async (url: string) =>
  (await rows<{ section_id: string }>(url, "SELECT section_id FROM docs")).map(
    (r) => r.section_id,
  );
const edgeEnds = async (url: string) =>
  (
    await rows<{ src_id: string; dst_id: string }>(
      url,
      "SELECT src_id, dst_id FROM edges",
    )
  ).flatMap((r) => [r.src_id, r.dst_id]);

async function commit(level: "secret" | "internal", message: string) {
  await bundle.write(FILE, note(level));
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", message]);
}

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/trust-spaces.md", POLICY);
  await bundle.write(OTHER_FILE, OTHER_NOTE);
  await commit("secret", "seed");
  local = await freshTestDatabase("g_local");
  cloud = await freshTestDatabase("g_cloud");
  lines = [];
});

afterEach(async () => {
  await local.drop();
  await cloud.drop();
  await bundle.cleanup();
});

describe("Absicherung 1: no row and no edge the cloud does not admit", () => {
  it("an edge to a secret section stays out of the cloud database; the local one has it", async () => {
    const indexer = newIndexer();
    try {
      await indexer.sync();
    } finally {
      await indexer.close();
    }
    // The premise: the edges exist, in the most closed database.
    const localEdges = await rows<{ src_id: string; dst_id: string }>(
      local.url,
      "SELECT src_id, dst_id FROM edges",
    );
    expect(localEdges).toContainEqual(
      expect.objectContaining({ src_id: OPEN, dst_id: SECRET }),
    );
    expect(localEdges).toContainEqual(
      expect.objectContaining({ src_id: OTHER, dst_id: SECRET }),
    );
    // The rule: the cloud holds the open section, and nothing names the
    // secret one — no row, no end of an edge.
    expect((await sectionIds(cloud.url)).sort()).toEqual([OPEN, OTHER]);
    expect(await edgeEnds(cloud.url)).not.toContain(SECRET);
  });

  it("the edge comes back when the cloud admits its far end, and goes when it no longer does", async () => {
    const indexer = newIndexer();
    try {
      await indexer.sync();
      expect(await edgeEnds(cloud.url)).not.toContain(SECRET);

      // A human lowers the level to internal (confirmed): now admitted.
      await commit("internal", "lowered");
      const r = await indexer.sync();
      expect(r.spaces.find((s) => s.space === "cloud")!.mode).toBe(
        "incremental",
      );
      expect((await sectionIds(cloud.url)).sort()).toEqual([OPEN, SECRET, OTHER]);
      const back = await rows<{ src_id: string; dst_id: string }>(
        cloud.url,
        "SELECT src_id, dst_id FROM edges",
      );
      expect(back).toContainEqual(
        expect.objectContaining({ src_id: OPEN, dst_id: SECRET }),
      );
      // Also from the note that did not change: only because every note's
      // edges were computed again when the cloud admitted a new section.
      expect(back).toContainEqual(
        expect.objectContaining({ src_id: OTHER, dst_id: SECRET }),
      );

      // Raised again: the row goes, and so does every edge naming it.
      await commit("secret", "raised");
      await indexer.sync();
      expect((await sectionIds(cloud.url)).sort()).toEqual([OPEN, OTHER]);
      expect(await edgeEnds(cloud.url)).not.toContain(SECRET);
    } finally {
      await indexer.close();
    }
  });

  it("with a broken first filter the second check still keeps the secret row out, and says so", async () => {
    const indexer = newIndexer({ breakFirstFilterForTest: true });
    let refused: number | undefined;
    try {
      const r = await indexer.sync();
      refused = r.spaces.find((s) => s.space === "cloud")!.refused;
    } finally {
      await indexer.close();
    }
    // The premise: the broken filter did let rows through to the second
    // check — the secret one, and the two sections of the seeded note
    // (makeBundle) whose level no human has confirmed.
    expect(refused).toBe(3);
    expect(lines.join("\n")).toMatch(
      new RegExp(`Absicherung 1: cloud: ${FILE}#${SECRET} not written \\(level secret above the ceiling internal\\)`),
    );
    expect((await sectionIds(cloud.url)).sort()).toEqual([OPEN, OTHER]);
    expect(await edgeEnds(cloud.url)).not.toContain(SECRET);
    // The most closed space is not filtered, and keeps everything.
    expect(await sectionIds(local.url)).toEqual(
      expect.arrayContaining([OPEN, SECRET]),
    );
  });
});

describe("Absicherung 2: the nightly comparison with git", () => {
  it("deletes a row the file does not admit, with its edges, and reports it", async () => {
    const indexer = newIndexer();
    try {
      await indexer.sync();
      // A writer past both filters (a fault in both, L1): the secret
      // section and the edge pointing at it land in the cloud database.
      const md = note("secret");
      const all = entriesForNote(
        FILE,
        readView(md),
        noteStateOf(parseDocument(md)),
      );
      const rogue = new PostgresVecIndex({
        embedder: new HashingEmbedder(64),
        url: cloud.url,
      });
      try {
        await rogue.upsert(all.filter((e) => e.section_id === SECRET));
        await rogue.upsertEdges([FILE], [
          {
            src_file: FILE,
            src_id: OPEN,
            rel: "see_also",
            dst_file: FILE,
            dst_id: SECRET,
            origin: "stored",
          },
        ]);
      } finally {
        await rogue.close();
      }
      // The premise: it is there now.
      expect((await sectionIds(cloud.url)).sort()).toEqual([OPEN, SECRET, OTHER]);
      expect(await edgeEnds(cloud.url)).toContain(SECRET);

      const report = await indexer.reconcile();
      expect(report).toEqual([
        { space: "cloud", checked: 3, deleted: 1, edges: 1 },
      ]);
      expect((await sectionIds(cloud.url)).sort()).toEqual([OPEN, OTHER]);
      expect(await edgeEnds(cloud.url)).not.toContain(SECRET);
      expect(lines.join("\n")).toContain(
        `Absicherung 2: cloud: ${FILE}#${SECRET} deleted`,
      );
      // The most closed space is not compared: it may hold everything.
      expect(await sectionIds(local.url)).toEqual(
      expect.arrayContaining([OPEN, SECRET]),
    );
    } finally {
      await indexer.close();
    }
  });

  it("reads the files with one batch, not one git show each", async () => {
    const git = new SystemGit(bundle.root);
    const indexer = newIndexer({ git });
    try {
      await indexer.sync();
      const shown: string[] = [];
      const batched: string[] = [];
      const show = git.show.bind(git);
      const showMany = git.showMany.bind(git);
      git.show = async (sha: string, path: string) => {
        shown.push(path);
        return show(sha, path);
      };
      git.showMany = async (sha: string, paths: readonly string[]) => {
        batched.push(...paths);
        return showMany(sha, paths);
      };
      expect(await indexer.reconcile()).toEqual([
        { space: "cloud", checked: 2, deleted: 0, edges: 0 },
      ]);
      expect(shown).not.toContain(FILE);
      expect(shown).not.toContain(OTHER_FILE);
      expect(batched).toEqual(expect.arrayContaining([FILE, OTHER_FILE]));
    } finally {
      await indexer.close();
    }
  });

  it("a clean database stays as it is", async () => {
    const indexer = newIndexer();
    try {
      await indexer.sync();
      const before = await sectionIds(cloud.url);
      expect(await indexer.reconcile()).toEqual([
        { space: "cloud", checked: 2, deleted: 0, edges: 0 },
      ]);
      expect(await sectionIds(cloud.url)).toEqual(before);
    } finally {
      await indexer.close();
    }
  });
});

describe("cloud_access: write_only (Schritt 11, 2026-11-20)", () => {
  it("nothing goes into the database of a write-only space, and a switch empties it", async () => {
    const indexer = newIndexer();
    try {
      await indexer.sync();
      expect(await sectionIds(cloud.url)).toContain(OPEN);
      expect(
        (await rows(cloud.url, "SELECT path FROM meta_files")).length,
      ).toBeGreaterThan(0);

      // The operator switches the space to write_only (the default: the
      // line is simply gone).
      await bundle.write(
        "schema/trust-spaces.md",
        POLICY.replace("    cloud_access: read_write\n", ""),
      );
      await bundle.git(["add", "-A"]);
      await bundle.git(["commit", "-q", "-m", "write_only"]);
      await indexer.sync();
      expect(await sectionIds(cloud.url)).toEqual([]);
      expect(await edgeEnds(cloud.url)).toEqual([]);
      expect(await rows(cloud.url, "SELECT path FROM meta_files")).toEqual([]);
      // The closed space is untouched.
      expect(await sectionIds(local.url)).toContain(OPEN);

      // And it stays empty with the next commit.
      await commit("internal", "more");
      const more = await indexer.sync();
      expect(await sectionIds(cloud.url)).toEqual([]);
      // Aufgabe B (2026-11-23): a new commit moves the write-only space's
      // commit marker (a write, so the pass logs its line); a pass with
      // nothing to do counts it as idle and writes no line.
      expect(more.spaces.find((s) => s.mode === "write_only")?.wrote).toBe(true);
      expect(more.idle).toBe(false);
      const idle = await indexer.sync();
      expect(idle.spaces.find((s) => s.mode === "write_only")?.wrote).toBe(false);
      expect(idle.idle).toBe(true);
    } finally {
      await indexer.close();
    }
  });
});
