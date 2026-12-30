import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  CLASSIFICATION_ORDER,
  type Classification,
  parseTrustSpaces,
  readableBundlesFor,
  spaceAdmits,
} from "@taflux/knowledge-store";
import { HashingEmbedder } from "@taflux/retrieval";
import { testPgUrl } from "@taflux/retrieval/testing";
import pg from "pg";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { loadBundleMap } from "../src/bundle-registry.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import { InProcessIndexService } from "../src/indexer/in-process.js";
import { Indexer } from "../src/indexer/indexer.js";
import { MetaFileSystem } from "../src/indexer/meta-files.js";
import { createIndexerService } from "../src/indexer/service.js";
import { loadTrustSpaces } from "../src/operations/search-index.js";
import { loadVocabulary } from "../src/operations/write-path.js";
import { buildServer } from "../src/server.js";
import { makeSpaceIndexes } from "../src/tools.js";

import { KGI_ALL } from "./helpers.js";

/**
 * The index service (indexer) against real databases (entwurf §7a).
 *
 * Runs only with `TAFLUX_TEST_PG_URL` naming a PostgreSQL 18 with pgvector
 * and pg_search where the user may create databases. Without one the
 * suite fails (Entscheid 17).
 *
 * Every test gets two fresh databases, one per trust space of the demo
 * (`local`, the most closed; `cloud`, filtering), and a copy of the demo
 * tree «Ingenieurbüro» (built once per run, kgi-tree.global-setup.ts).
 */

const PG_URL = testPgUrl();
const EXAMPLE = inject("kgiTree");
/** Readable without sign-in (readers: everyone). */
const REISEN = "brandschutz/entrauchung.md";
const WERTE = "grundlagen/leitbild.md";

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

function newIndexer(log: (line: string) => void = () => undefined): Indexer {
  return new Indexer({
    git: new SystemGit(root),
    embedder: new HashingEmbedder(256),
    spaces: [
      { name: "local", url: dbs.local },
      { name: "cloud", url: dbs.cloud },
    ],
    log,
  });
}

const git = (args: string) => execSync(`git ${args}`, { cwd: root, encoding: "utf8" }).trim();

describe("index service (TAFLUX_TEST_PG_URL)", () => {
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "taflux-indexer-"));
    cpSync(EXAMPLE, root, { recursive: true });
    const ignore = existsSync(join(root, ".gitignore")) ? readFileSync(join(root, ".gitignore"), "utf8") : "";
    writeFileSync(join(root, ".gitignore"), `${ignore}\n.taflux/\n`);
    execSync("git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init", { cwd: root });
    admin = new pg.Client({ connectionString: PG_URL });
    await admin.connect();
    const tag = Math.random().toString(36).slice(2, 8);
    const names = {
      local: `taflux_t_local_${tag}`,
      cloud: `taflux_t_cloud_${tag}`,
    };
    for (const n of Object.values(names)) {
      await admin.query(`CREATE DATABASE ${n}`);
      created.push(n);
      // Extensions as the setup script does it (superuser), pgvector first.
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

  it("first pass fills each database with what its space admits, and sets the marker to HEAD", async () => {
    const indexer = newIndexer();
    try {
      const report = await indexer.sync();
      expect(report.spaces.map((s) => [s.space, s.mode])).toEqual([
        ["local", "full"],
        ["cloud", "full"],
      ]);
      const head = git("rev-parse HEAD");
      for (const url of [dbs.local, dbs.cloud]) {
        const [m] = await query<{ indexed_commit: string }>(url, "SELECT indexed_commit FROM taflux_meta");
        expect(m!.indexed_commit).toBe(head);
      }
      const local = await query<{ n: string }>(dbs.local, "SELECT count(*) AS n FROM docs");
      const cloud = await query<{ n: string }>(dbs.cloud, "SELECT count(*) AS n FROM docs");
      expect(Number(local[0]!.n)).toBeGreaterThan(Number(cloud[0]!.n));
      expect(Number(cloud[0]!.n)).toBeGreaterThan(0);
      // Second half: the vectors were computed once, for the closed space;
      // the cloud database got every one of them from the cache.
      expect(report.vectors.computed).toBe(Number(local[0]!.n));
    } finally {
      await indexer.close();
    }
  });

  it("leak test: the cloud database holds nothing its space does not admit", async () => {
    const indexer = newIndexer();
    try {
      await indexer.sync();
    } finally {
      await indexer.close();
    }
    const policy = parseTrustSpaces(readFileSync(join(root, "schema/trust-spaces.md"), "utf8"));
    const cloud = policy.spaces.find((s) => s.name === "cloud")!;
    const rows = await query<{
      section_id: string;
      classification: string;
      classification_confirmed: boolean;
      trust: string;
      trust_admits_cloud: boolean;
      validity: string;
    }>(
      dbs.cloud,
      "SELECT section_id, classification, classification_confirmed, trust, trust_admits_cloud, validity FROM docs",
    );
    expect(rows.length).toBeGreaterThan(0);
    const ceiling = CLASSIFICATION_ORDER.indexOf(cloud.max_classification as Classification);
    for (const r of rows) {
      expect(CLASSIFICATION_ORDER.indexOf(r.classification as Classification)).toBeLessThanOrEqual(ceiling);
      expect(spaceAdmits(cloud, r)).toBe(true);
    }
    // And the local database does hold sections above the cloud ceiling, so
    // the check above had something to keep out.
    const above = await query<{ n: string }>(
      dbs.local,
      "SELECT count(*) AS n FROM docs WHERE classification = ANY($1)",
      [CLASSIFICATION_ORDER.slice(ceiling + 1)],
    );
    expect(Number(above[0]!.n)).toBeGreaterThan(0);
  });

  it("one partition per set of reader groups, the same groups in any order share it, and a search reads only the partitions of its sets", async () => {
    const indexer = newIndexer();
    try {
      await indexer.sync();
    } finally {
      await indexer.close();
    }
    const parts = await query<{ relname: string }>(
      dbs.local,
      `SELECT c.relname FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
         JOIN pg_class p ON p.oid = i.inhparent WHERE p.relname = 'docs'`,
    );
    const sets = await query<{ readers_key: string; bundles: string[] }>(
      dbs.local,
      "SELECT readers_key, array_agg(DISTINCT bundle_id ORDER BY bundle_id) AS bundles FROM docs GROUP BY readers_key",
    );
    expect(parts.length).toBe(sets.length);
    expect(parts.every((p) => /^docs_r_[0-9a-f]{16}$/.test(p.relname))).toBe(true);
    // The demo has more bundles than sets of reader groups (bundles share a partition).
    const bundleCount = sets.reduce((n, c) => n + c.bundles.length, 0);
    expect(sets.length).toBeLessThan(bundleCount);
    // The key is the sorted list of groups: the demo writes
    // `[administration, geschaeftsleitung]` in some manifests and
    // `[geschaeftsleitung, administration]` in others, and all of them lie
    // in one partition.
    for (const c of sets) {
      if (c.readers_key === "") continue;
      const groups = JSON.parse(c.readers_key) as string[];
      expect(groups).toEqual([...new Set(groups)].sort());
    }
    const office = sets.find((c) => c.readers_key === '["administration","geschaeftsleitung"]');
    expect(office?.bundles.length).toBeGreaterThanOrEqual(2);
    expect(sets.find((c) => c.readers_key === '["geschaeftsleitung","administration"]')).toBeUndefined();
    // `bundle_reader_groups` names exactly where each bundle's rows lie.
    const listed = await query<{ bundle_id: string; readers_key: string }>(
      dbs.local,
      "SELECT bundle_id, readers_key FROM bundle_reader_groups",
    );
    const pairs = (rows: { bundle_id: string; readers_key: string }[]): string[] =>
      rows.map((r) => JSON.stringify([r.bundle_id, r.readers_key])).sort();
    expect(pairs(listed)).toEqual(
      pairs(sets.flatMap((c) => c.bundles.map((b) => ({ bundle_id: b, readers_key: c.readers_key })))),
    );
    const plan = await query<{ "QUERY PLAN": string }>(
      dbs.local,
      `EXPLAIN SELECT file FROM docs
        WHERE bundle_id = ANY($1) AND readers_key = ANY($2) AND body ||| 'Entrauchung'`,
      [office!.bundles, [office!.readers_key]],
    );
    const text = plan.map((r) => r["QUERY PLAN"]).join("\n");
    // Exactly one partition scanned, by its BM25 index (the one Postgres
    // created from the index on the parent table).
    const scanned = text.match(/ on (docs_r_[0-9a-f]{16})/g) ?? [];
    expect(new Set(scanned).size).toBe(1);
    // Its name lists the indexed columns, the note's title among them (ADR 0073)
    expect(text).toMatch(/docs_r_[0-9a-f]{16}_id_title_section_id_body_note_title_idx/);
    // Through pg_search, in either of its two plans: an index scan with its
    // operator (`::paradedb.searchqueryinput`), or its own scan
    // (`Custom Scan (ParadeDB Base Scan)`). The indexes of an empty database
    // are built after loading (ADR 0058), so the planner takes the second
    // for the first pass of this test.
    expect(text).toMatch(/paradedb/i);
  });

  it("after a write only the changed note is read, and the unchanged sections need no new vectors", async () => {
    const indexer = newIndexer();
    try {
      await indexer.sync();
      const asker = KGI_ALL;
      const server = buildServer({
        currentPerson: () => asker,
        bundleRoot: root,
        author: { name: "t", email: "t@t" },
        actor: "human",
      });
      const [ct, st] = InMemoryTransport.createLinkedPair();
      const c = new Client({ name: "t", version: "0" });
      await Promise.all([server.connect(st), c.connect(ct)]);
      const note = (await c.callTool({
        name: "read_note",
        arguments: { file: REISEN },
      })) as unknown as {
        structuredContent: { sections: { id: string }[] };
      };
      const id = note.structuredContent.sections[0]!.id;
      const res = await c.callTool({
        name: "write_section",
        arguments: {
          file: REISEN,
          section_id: id,
          body: "Neu eingelesen nach dem Commit.",
        },
      });
      expect(res.isError).toBeFalsy();
      await c.close();
      await server.close();

      const report = await indexer.sync();
      expect(report.spaces.find((s) => s.space === "local")).toMatchObject({
        mode: "incremental",
        notes: 1,
      });
      // One section's text changed; the note's other sections came from
      // the cache. The cloud pass found everything in the cache.
      expect(report.vectors.computed).toBe(1);
      const rows = await query<{ body: string }>(
        dbs.local,
        "SELECT body FROM docs WHERE file = $1 AND section_id = $2",
        [REISEN, id],
      );
      expect(rows[0]!.body).toContain("Neu eingelesen nach dem Commit.");
      const [m] = await query<{ indexed_commit: string }>(dbs.local, "SELECT indexed_commit FROM taflux_meta");
      expect(m!.indexed_commit).toBe(git("rev-parse HEAD"));
    } finally {
      await indexer.close();
    }
  });

  // An older index service reads notes in a format it does not know: no
  // section, but the commit noted as read. The newer one must read
  // everything again though the commit is the same (ADR 0025, point 3);
  // else the search finds nothing and no error says why.
  it("databases an older version left at the same commit without sections are read anew", async () => {
    const first = newIndexer();
    try {
      await first.sync();
    } finally {
      await first.close();
    }
    const counts = async () => ({
      local: (await query(dbs.local, "SELECT 1 FROM docs")).length,
      cloud: (await query(dbs.cloud, "SELECT 1 FROM docs")).length,
      directory: (await query(dbs.local, "SELECT 1 FROM catalog.sections")).length,
    });
    const full = await counts();
    expect(Math.min(full.local, full.cloud, full.directory)).toBeGreaterThan(0);
    const empty = async () => {
      for (const url of [dbs.local, dbs.cloud]) await query(url, "DELETE FROM docs");
      await query(dbs.local, "DELETE FROM catalog.sections");
    };

    // The other half: at the current numbers the same commit is not read
    // again, so the numbers alone carry the repair.
    await empty();
    const same = newIndexer();
    try {
      const report = await same.sync();
      expect(report.spaces.map((s) => s.mode)).toEqual(["unchanged", "unchanged"]);
      expect(await counts()).toEqual({ local: 0, cloud: 0, directory: 0 });
    } finally {
      await same.close();
    }

    // The numbers before ADR 0097 and ADR 0099.
    for (const url of [dbs.local, dbs.cloud]) await query(url, "UPDATE taflux_meta SET version = 7");
    await query(dbs.local, "UPDATE catalog.repos SET layout = 9");
    const newer = newIndexer();
    try {
      const report = await newer.sync();
      expect(report.commit).toBe(git("rev-parse HEAD"));
      expect(report.spaces.map((s) => s.mode)).toEqual(["full", "full"]);
      expect(await counts()).toEqual(full);
    } finally {
      await newer.close();
    }
  });

  // §8, rule 1 of docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md: only git is
  // the truth; every row in a database is derived
  // and may be thrown away at any time. That only holds if reading
  // everything anew gives the same rows as reading commit after commit:
  // tested apart, an incremental pass that forgets to remove a row, or
  // keeps an old edge, stays green.
  it("rebuilt from scratch gives the same rows as read commit by commit (rule 1)", async () => {
    const snapshot = async (url: string) => {
      const docs = await query<{ r: string }>(url, "SELECT (to_jsonb(d) - 'id')::text AS r FROM docs d ORDER BY 1");
      const edges = await query<{ r: string }>(url, "SELECT (to_jsonb(e) - 'id')::text AS r FROM edges e ORDER BY 1");
      return { docs: docs.map((x) => x.r), edges: edges.map((x) => x.r) };
    };
    const indexer = newIndexer();
    try {
      await indexer.sync();
      // Three kinds of change, each in its own commit: a changed text, a
      // deleted note, a new note (a copy under another name, so its ids
      // collide with nothing only if the indexer keeps files apart).
      const reisen = readFileSync(join(root, REISEN), "utf8");
      writeFileSync(join(root, REISEN), reisen.replace(/\n\n([^\n#][^\n]*)/, "\n\n$1 Ergänzt am 2026-11-20."));
      git("-c user.name=t -c user.email=t@t commit -qam changed");
      git(`rm -q ${WERTE}`);
      git("-c user.name=t -c user.email=t@t commit -qm gone");
      const incremental = await indexer.sync();
      expect(incremental.spaces.every((s) => s.mode === "incremental")).toBe(true);
      const stepwise = {
        local: await snapshot(dbs.local),
        cloud: await snapshot(dbs.cloud),
      };
      // The premise: the changes did reach the rows, so the comparison
      // below compares something.
      expect(stepwise.local.docs.join("\n")).toContain("Ergänzt am 2026-11-20.");
      expect(stepwise.local.docs.join("\n")).not.toContain(`"${WERTE}"`);

      const full = await indexer.sync({ full: true });
      expect(full.spaces.every((s) => s.mode === "full")).toBe(true);
      expect(await snapshot(dbs.local)).toEqual(stepwise.local);
      expect(await snapshot(dbs.cloud)).toEqual(stepwise.cloud);
    } finally {
      await indexer.close();
    }
  });

  // Step 5 of docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-4e06a1b: the
  // metadata an endpoint without the folder needs, in a
  // table of every database, by a fixed list. Both halves: exactly the
  // list goes in (the useful side), and what is not on it stays out — a
  // note under schema/ and the field `admins` (the safe side).
  describe("meta_files: the metadata by a fixed list (step 5)", () => {
    const metaRows = (url: string) =>
      query<{ path: string; content: string; commit: string }>(
        url,
        "SELECT path, content, commit FROM meta_files ORDER BY path",
      );

    it("the database of an endpoint without the folder holds exactly the list; the most closed one none (ADR 0034)", async () => {
      // The counter-check needs something to keep out.
      writeFileSync(join(root, "schema", "notiz.md"), "# Eine Notiz unter schema\n\nKein Metadatum.\n");
      git("add -A");
      git("-c user.name=t -c user.email=t@t commit -qm notiz");
      const indexer = newIndexer();
      try {
        await indexer.sync();
      } finally {
        await indexer.close();
      }
      const manifests = execSync("git ls-files '*.taflux.yaml'", {
        cwd: root,
        encoding: "utf8",
      })
        .trim()
        .split("\n")
        .filter((l) => l !== "");
      expect(manifests.length).toBeGreaterThan(0);
      const expected = [
        "schema/repo.md",
        "schema/roles.md",
        "schema/trust-spaces.md",
        "schema/vocabulary.md",
        ...manifests,
      ].sort();
      const head = git("rev-parse HEAD");
      // The most closed space's endpoints have the folder: no copy there.
      expect(await metaRows(dbs.local)).toEqual([]);
      for (const url of [dbs.cloud]) {
        const rows = await metaRows(url);
        expect(rows.map((r) => r.path).sort()).toEqual(expected);
        expect(rows.every((r) => r.commit === head)).toBe(true);
        const repo = rows.find((r) => r.path === "schema/repo.md")!.content;
        // The source has company, admins and git_author; only the two
        // quarantine fields go out.
        expect(readFileSync(join(root, "schema/repo.md"), "utf8")).toContain("admins:");
        expect(repo).not.toContain("admins");
        expect(repo).not.toContain("company");
        expect(repo).not.toContain("git_author");
        expect(repo).toContain("quarantine_expiry_days: 14");
        expect(repo).toContain("quarantine_quota_per_client: 50");
        // The others byte for byte as committed.
        const vocab = rows.find((r) => r.path === "schema/vocabulary.md")!;
        expect(vocab.content).toBe(readFileSync(join(root, "schema/vocabulary.md"), "utf8"));
      }
    });

    it("an endpoint without the folder reads the same vocabulary, bundles, roles and trust spaces", async () => {
      const indexer = newIndexer();
      try {
        await indexer.sync();
      } finally {
        await indexer.close();
      }
      const meta = new MetaFileSystem(await metaRows(dbs.cloud));
      const folder = new BundleFileSystem(root);
      expect(await loadTrustSpaces(meta)).toEqual(await loadTrustSpaces(folder));
      expect(await loadVocabulary(meta)).toEqual(await loadVocabulary(folder));
      const viaMeta = await loadBundleMap(meta);
      const viaFolder = await loadBundleMap(folder);
      expect(viaMeta.size).toBeGreaterThan(0);
      expect(viaMeta.size).toBe(viaFolder.size);
      // Which bundles a person may read is the same either way: the
      // manifests name the readers, schema/roles.md the groups of an
      // actor without sign-in.
      const person = { id: "p", name: "P", groups: ["projekt-a"] };
      expect(readableBundlesFor(viaMeta, person).ids).toEqual(readableBundlesFor(viaFolder, person).ids);
      expect(readableBundlesFor(viaMeta, "agent").ids).toEqual(readableBundlesFor(viaFolder, "agent").ids);
      expect(readableBundlesFor(viaMeta, "agent").ids.length).toBeGreaterThan(0);
      // Nothing outside the list exists there, and nothing can be written.
      expect(await meta.readFile(REISEN)).toBeNull();
      await expect(meta.writeFile("schema/vocabulary.md", "x")).rejects.toThrow(/writes no file/);
    });

    it("a change of a structural file moves them; an edit of a note leaves them", async () => {
      const indexer = newIndexer();
      try {
        await indexer.sync();
        const before = await metaRows(dbs.cloud);
        const reisen = readFileSync(join(root, REISEN), "utf8");
        writeFileSync(join(root, REISEN), `${reisen}\nEin Satz mehr.\n`);
        git("-c user.name=t -c user.email=t@t commit -qam note");
        await indexer.sync();
        expect(await metaRows(dbs.cloud)).toEqual(before);

        const vocab = readFileSync(join(root, "schema/vocabulary.md"), "utf8");
        writeFileSync(join(root, "schema/vocabulary.md"), `${vocab}\nGeändert am 2026-11-20.\n`);
        git("-c user.name=t -c user.email=t@t commit -qam vocab");
        await indexer.sync();
        const after = await metaRows(dbs.cloud);
        const head = git("rev-parse HEAD");
        expect(after.every((r) => r.commit === head)).toBe(true);
        expect(after.find((r) => r.path === "schema/vocabulary.md")!.content).toContain("Geändert am 2026-11-20.");
      } finally {
        await indexer.close();
      }
    });
  });

  it("a deleted note leaves both databases; a nothing-changed pass touches nothing", async () => {
    const indexer = newIndexer();
    try {
      await indexer.sync();
      git(`rm -q ${WERTE}`);
      git("-c user.name=t -c user.email=t@t commit -qm gone");
      const report = await indexer.sync();
      expect(report.spaces.every((s) => s.mode === "incremental" && s.removed === 1)).toBe(true);
      for (const url of [dbs.local, dbs.cloud]) {
        const rows = await query(url, `SELECT 1 FROM docs WHERE file = '${WERTE}'`);
        expect(rows).toEqual([]);
      }
      const again = await indexer.sync();
      expect(again.spaces.every((s) => s.mode === "unchanged")).toBe(true);
    } finally {
      await indexer.close();
    }
  });

  // Aufgabe B: a check every 10 s wrote a line each time, also
  // with nothing to do. Both halves together: a pass with nothing to do
  // writes no line, and a pass that reads a commit still writes its line
  // (otherwise «quiet» could be reached by writing no line at all).
  it("a pass with nothing to do writes no log line; a pass that reads a commit writes one", async () => {
    const lines: string[] = [];
    const indexer = newIndexer((l) => lines.push(l));
    try {
      const first = await indexer.sync();
      expect(first.idle).toBe(false);
      expect(lines.filter((l) => l.startsWith("commit "))).toHaveLength(1);

      lines.length = 0;
      const again = await indexer.sync();
      expect(again.idle).toBe(true);
      expect(again.spaces.every((s) => s.mode === "unchanged")).toBe(true);
      expect(lines).toEqual([]);

      git(`rm -q ${WERTE}`);
      git("-c user.name=t -c user.email=t@t commit -qm gone");
      const changed = await indexer.sync();
      expect(changed.idle).toBe(false);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(/^commit [0-9a-f]{12}: .*incremental/);
    } finally {
      await indexer.close();
    }
  });

  // No endpoint builds an index: the endpoint passes the service's count on
  // unchanged. Which sections were withheld, and the search, are recorded
  // nowhere (ADR 0112).
  it("the withheld count comes from the service and reaches the endpoint unchanged; no log says which", async () => {
    const indexer = newIndexer();
    try {
      await indexer.sync();
      const query = "Entrauchung Tiefgarage Projekt";
      const readable = readableBundlesFor(await loadBundleMap(new BundleFileSystem(root)), KGI_ALL);
      const viaService = await indexer.withheld("cloud", query, 20, readable.ids);
      expect(viaService.checked).toBe(true);
      // Both halves: with every bundle something is withheld, with none, or
      // with an id the tree does not know, nothing is.
      expect(viaService.withheld).toBeGreaterThan(0);
      for (const ids of [[], ["bnd_ffffff"]]) {
        expect(await indexer.withheld("cloud", query, 20, ids)).toEqual({ withheld: 0, unconfirmed: 0, checked: true });
      }
      const endpoint = makeSpaceIndexes(new BundleFileSystem(root), new HashingEmbedder(256), "cloud", {
        service: new InProcessIndexService(indexer),
        ownUrl: dbs.cloud,
      });
      expect(await endpoint.withheldFor(query, 20, readable)).toEqual(viaService);
      expect(existsSync(join(root, ".taflux", "audit"))).toBe(false);
    } finally {
      await indexer.close();
    }
  });

  it("the service refuses calls without the token and answers counts only", async () => {
    const indexer = newIndexer();
    const svc = createIndexerService({
      indexer,
      token: "s3cret",
      pollMs: 0,
      debounceMs: 10,
    });
    const http = svc.app.listen(0, "127.0.0.1");
    try {
      await indexer.sync();
      const port = (http.address() as { port: number }).port;
      const base = `http://127.0.0.1:${port}`;
      const no = await fetch(`${base}/withheld`, { method: "POST" });
      expect(no.status).toBe(401);
      const yes = await fetch(`${base}/withheld`, {
        method: "POST",
        headers: {
          authorization: "Bearer s3cret",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          space: "cloud",
          query: "Entrauchung",
          bundles: [],
        }),
      });
      const body = (await yes.json()) as Record<string, unknown>;
      expect(Object.keys(body).sort()).toEqual(["checked", "unconfirmed", "withheld"]);
      expect(body.checked).toBe(true);
      // Nobody said what the person may read: nothing is counted.
      const unsaid = await fetch(`${base}/withheld`, {
        method: "POST",
        headers: { authorization: "Bearer s3cret", "content-type": "application/json" },
        body: JSON.stringify({ space: "cloud", query: "Entrauchung" }),
      });
      expect(await unsaid.json()).toEqual({ withheld: 0, checked: false });
    } finally {
      svc.stop();
      http.close();
      await indexer.close();
    }
  });

  it("an endpoint behind the service opens its database read-only: its role cannot write, and its search works", async () => {
    const indexer = newIndexer();
    try {
      await indexer.sync();
    } finally {
      await indexer.close();
    }
    const dbName = new URL(dbs.cloud).pathname.slice(1);
    const role = `reader_${dbName}`;
    await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD 'r'`);
    await query(dbs.cloud, `GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${role}`);
    const u = new URL(dbs.cloud);
    u.username = role;
    u.password = "r";
    const readerUrl = u.toString();
    try {
      await expect(query(readerUrl, "DELETE FROM docs")).rejects.toThrow(/permission denied/);
      const { PostgresVecIndex } = await import("@taflux/retrieval");
      const index = new PostgresVecIndex({
        url: readerUrl,
        embedder: new HashingEmbedder(256),
        readOnly: true,
        hideEdgesToMissing: true,
      });
      const bundles = readableBundlesFor(await loadBundleMap(new BundleFileSystem(root)), "agent");
      const r = await index.query("Entrauchung", {
        bundles,
        mode: "permissive",
        limit: 5,
      });
      expect(r.hits.length).toBeGreaterThan(0);
      // A write call on a read-only index changes nothing and does not fail.
      await index.upsert([]);
      await index.close();
    } finally {
      // Privileges live in the cloud database; drop them there first.
      await query(dbs.cloud, `DROP OWNED BY ${role} CASCADE`).catch(() => undefined);
      await admin.query(`DROP ROLE IF EXISTS ${role}`).catch(() => undefined);
    }
  });
});
