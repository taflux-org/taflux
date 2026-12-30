import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EdgeCache } from "../src/edge-cache.js";
import { HashingEmbedder } from "../src/embedder.js";
import { CachingEmbedder } from "../src/embedding-cache.js";
import { READER_RIGHTS_SQL, revokeReaderSql } from "../src/postgres-index.js";
import { testPgUrl } from "../src/testing.js";

/**
 * The reading role reads the parent tables only (ADR 0022): `docs`, `edges`,
 * `taflux_meta`, and `meta_files` — no partition of `docs`, not the embedding cache.
 *
 * Why it matters: PostgreSQL checks the rights of the table a query names.
 * With a right on a partition the reading role could read it directly,
 * past every rule on `docs`. So docker/postgres/roles.sh must not grant
 * SELECT on every table, present and future (default privileges).
 *
 * Runs against a real PostgreSQL, with `TAFLUX_TEST_PG_URL` (TEST.md), as a
 * user that may create roles and databases. Without one it fails
 * (Entscheid 17).
 * Needs no extension: the tables here are plain stand-ins with the same
 * names and the same partitioning as the index.
 *
 * Both halves in one test: the premise (the old default privileges DO let
 * the reader into a partition) and the rule (after READER_RIGHTS_SQL it may
 * read `docs`, and nothing else).
 */

const URL = testPgUrl();
const OWNER = "taflux_rr_owner";
// The reading role is named like its database, as in roles.sh.
const READER = "taflux_rr_reader";
const PW = "taflux-rr-test";

function urlFor(user: string, db: string): string {
  const u = new globalThis.URL(URL!);
  u.username = user;
  u.password = PW;
  u.pathname = `/${db}`;
  return u.toString();
}

async function as<T>(user: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: urlFor(user, READER) });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

const canRead = (user: string, table: string): Promise<boolean> =>
  as(user, async (c) => {
    try {
      await c.query(`SELECT * FROM ${table}`);
      return true;
    } catch (err) {
      if (/permission denied/.test(String(err))) return false;
      throw err;
    }
  });

describe("reading role: parent tables only (PostgreSQL)", () => {
  let admin: pg.Client;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${READER}`);
    for (const r of [READER, OWNER]) {
      await admin.query(`DROP ROLE IF EXISTS ${r}`);
      await admin.query(`CREATE ROLE ${r} LOGIN PASSWORD '${PW}'`);
    }
    await admin.query(`CREATE DATABASE ${READER} OWNER ${OWNER}`);
    // As an older roles.sh did: the schema belongs to the owner,
    // and every table the owner creates is readable by the reader.
    const db = new pg.Client({
      connectionString: (() => {
        const u = new globalThis.URL(URL!);
        u.pathname = `/${READER}`;
        return u.toString();
      })(),
    });
    await db.connect();
    await db.query(`ALTER SCHEMA public OWNER TO ${OWNER}`);
    await db.query(`GRANT USAGE ON SCHEMA public TO ${READER}`);
    await db.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${OWNER} IN SCHEMA public
         GRANT SELECT ON TABLES TO ${READER}`,
    );
    await db.end();
    await as(OWNER, async (c) => {
      await c.query("CREATE TABLE docs (bundle_id text, body text) PARTITION BY LIST (bundle_id)");
      await c.query("CREATE TABLE docs_b_one PARTITION OF docs FOR VALUES IN ('bnd_one')");
      await c.query("CREATE TABLE edges (src text)");
      await c.query("CREATE TABLE taflux_meta (v int)");
      // docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-4e06a1b.
      await c.query("CREATE TABLE meta_files (path text)");
      await c.query("CREATE TABLE delivery_omissions (delivery_id text)");
      await c.query("CREATE TABLE term_usage (kind text)");
      // At which rules something is missing: numbers only (ADR 0114).
      await c.query("CREATE TABLE precedence_not_here (file text)");
      // The stages a search goes through (ADR 0071).
      await c.query("CREATE TABLE bundle_reader_groups (bundle_id text, readers_key text)");
      // Where the far ends of edges lie (ADR 0074).
      await c.query("CREATE TABLE doc_files (file text, bundle_id text)");
      await c.query("CREATE TABLE embeddings (h text)");
      await c.query("INSERT INTO docs VALUES ('bnd_one', 'text')");
    });
  });

  afterAll(async () => {
    await admin.query(`DROP DATABASE IF EXISTS ${READER}`);
    await admin.query(`DROP ROLE IF EXISTS ${READER}`);
    await admin.query(`DROP ROLE IF EXISTS ${OWNER}`);
    await admin.end();
  });

  it("before: the old default privileges let the reader into a partition (the premise)", async () => {
    expect(await canRead(READER, "docs_b_one")).toBe(true);
    expect(await canRead(READER, "embeddings")).toBe(true);
  });

  it("after READER_RIGHTS_SQL: docs, edges, taflux_meta, meta_files yes; partition and cache no", async () => {
    await as(OWNER, (c) => c.query(READER_RIGHTS_SQL));
    expect(await canRead(READER, "docs")).toBe(true);
    expect(await canRead(READER, "edges")).toBe(true);
    expect(await canRead(READER, "taflux_meta")).toBe(true);
    // The metadata of an endpoint without the folder.
    expect(await canRead(READER, "meta_files")).toBe(true);
    // The counts the index service writes for it (Entscheid 24).
    expect(await canRead(READER, "delivery_omissions")).toBe(true);
    expect(await canRead(READER, "term_usage")).toBe(true);
    expect(await canRead(READER, "precedence_not_here")).toBe(true);
    // A search asks it which partitions to read (ADR 0071).
    expect(await canRead(READER, "bundle_reader_groups")).toBe(true);
    // The bundle of a file, for the far ends of edges (ADR 0074).
    expect(await canRead(READER, "doc_files")).toBe(true);
    expect(await canRead(READER, "docs_b_one")).toBe(false);
    expect(await canRead(READER, "embeddings")).toBe(false);
    // Through the parent the reader still gets the rows.
    const rows = await as(READER, (c) => c.query("SELECT body FROM docs"));
    expect(rows.rows).toEqual([{ body: "text" }]);
  });

  it("a partition created later is closed by revokeReaderSql, despite old default privileges", async () => {
    await as(OWNER, async (c) => {
      await c.query("CREATE TABLE docs_b_two PARTITION OF docs FOR VALUES IN ('bnd_two')");
      await c.query(revokeReaderSql("docs_b_two"));
    });
    expect(await canRead(READER, "docs_b_two")).toBe(false);
  });

  // docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-96d76fc: the vector
  // cache moves into its own schema `cache`, so the derived index can
  // be thrown away without it. Two halves in one test: the old cache is
  // MOVED, not lost (the useful side), and the reader cannot reach the new
  // place, not even through the default privileges above (the safe side).
  it("the vector cache moves to schema cache, keeps its rows, and the reader cannot reach it", async () => {
    // pgvector is not a trusted extension: the superuser creates it, as
    // docker/postgres/init-spaces.sh does in the deployment.
    const su = new pg.Client({
      connectionString: (() => {
        const u = new globalThis.URL(URL);
        u.pathname = `/${READER}`;
        return u.toString();
      })(),
    });
    await su.connect();
    await su.query("CREATE EXTENSION IF NOT EXISTS vector");
    await su.end();
    await as(OWNER, async (c) => {
      await c.query("DROP TABLE IF EXISTS embeddings");
      await c.query(`CREATE TABLE embeddings (
        input_hash text NOT NULL, model text NOT NULL,
        prep_version integer NOT NULL, vector halfvec NOT NULL,
        PRIMARY KEY (input_hash, model, prep_version))`);
      await c.query("INSERT INTO embeddings VALUES ('old', 'm/3', 1, '[1,2,3]')");
    });
    // The premise: the old place was readable under the old privileges.
    expect(await canRead(READER, "embeddings")).toBe(true);

    const cache = new CachingEmbedder(new HashingEmbedder(8), urlFor(OWNER, READER));
    await cache.embed(["a section text"]);
    await cache.close();

    const rows = await as(OWNER, (c) => c.query("SELECT input_hash FROM cache.embeddings ORDER BY input_hash"));
    // The row from before is still there, next to the new one.
    expect(rows.rows.map((r) => r.input_hash)).toContain("old");
    expect(rows.rows).toHaveLength(2);
    const gone = await as(OWNER, (c) => c.query("SELECT to_regclass('public.embeddings') AS t"));
    expect(gone.rows[0].t).toBeNull();
    expect(await canRead(READER, "cache.embeddings")).toBe(false);
  });

  // ADR 0053: the edges of every note, beside the vector cache. Both sides:
  // the index service's role keeps and finds an entry (the useful side),
  // the reading role cannot reach the table (the safe side; ADR 0022).
  it("the edge cache lies in schema cache: the owner keeps and finds an entry, the reader cannot reach it", async () => {
    const cache = new EdgeCache(urlFor(OWNER, READER));
    try {
      const edges = [
        {
          src_file: "a/n.md",
          src_id: "sec-aaaaaa",
          rel: "betrifft",
          ref: { bundleId: "bnd_aaaaaa", file: "", sectionId: "sec-bbbbbb" },
          origin: "stored",
          state: "confirmed",
        },
      ];
      await cache.put("local", [
        { blob: "b1", path: "a/n.md", context: "ctx", edges },
        { blob: "b1", path: "c/m.md", context: "ctx-c", edges: [] },
      ]);
      const found = await cache.get("local", [{ blob: "b1", path: "a/n.md", context: "ctx" }]);
      expect(found.get("a/n.md")).toEqual(edges);
      // Another text, another structure: not found.
      expect((await cache.get("local", [{ blob: "b2", path: "a/n.md", context: "ctx" }])).size).toBe(0);
      expect((await cache.get("local", [{ blob: "b1", path: "a/n.md", context: "other" }])).size).toBe(0);
      // The structure is per note (ADR 0055): one query, each note with its
      // own context, each found only under its own.
      const both = await cache.get("local", [
        { blob: "b1", path: "a/n.md", context: "ctx" },
        { blob: "b1", path: "c/m.md", context: "ctx-c" },
      ]);
      expect([...both.keys()].sort()).toEqual(["a/n.md", "c/m.md"]);
      expect((await cache.get("local", [{ blob: "b1", path: "c/m.md", context: "ctx" }])).size).toBe(0);
    } finally {
      await cache.close();
    }
    expect(await canRead(READER, "cache.note_edges")).toBe(false);
  });
});
