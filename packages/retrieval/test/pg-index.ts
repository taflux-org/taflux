import { afterAll, afterEach, beforeEach } from "vitest";
import pg from "pg";

import {
  PostgresVecIndex,
  type PostgresVecIndexOptions,
} from "../src/postgres-index.js";
import { freshTestDatabase, type TestDatabase } from "../src/testing.js";

/**
 * A PostgreSQL index on a fresh database of its own, for one test.
 *
 * Until 2026-11-20 these tests built `SqliteVecIndex` in memory: the index
 * the deployment never used. SQLite is gone (docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69, Entscheid 4); every test here now runs against the
 * index the deployment runs. Indexes are closed and databases dropped after
 * the file.
 */
const indexes: PostgresVecIndex[] = [];
/** Indexes opened inside the running test (and its beforeEach). */
let inTest: PostgresVecIndex[] | undefined;

// Each open index keeps up to four connections; a file opens dozens. Close
// what a test opened when it ends, so parallel files stay well below the
// server's connection limit. Indexes from a beforeAll live for the file.
beforeEach(() => {
  inTest = [];
});
afterEach(async () => {
  for (const i of inTest ?? []) await i.close().catch(() => undefined);
  inTest = undefined;
});
const databases = new Map<PostgresVecIndex, TestDatabase>();
const toDrop: TestDatabase[] = [];

export async function pgIndex(
  opts: Omit<PostgresVecIndexOptions, "url">,
): Promise<PostgresVecIndex> {
  const db = await freshTestDatabase("r");
  toDrop.push(db);
  const index = new PostgresVecIndex({ ...opts, url: db.url });
  indexes.push(index);
  inTest?.push(index);
  databases.set(index, db);
  return index;
}

/**
 * Another index on the same database as `of`: what a second process, or a
 * restart, opens. Replaces the SQLite file (`path`) these tests used for it.
 */
export function pgIndexOn(
  of: PostgresVecIndex,
  opts: Omit<PostgresVecIndexOptions, "url">,
): PostgresVecIndex {
  const db = databases.get(of);
  if (!db) throw new Error("pgIndexOn: index not made by pgIndex");
  const index = new PostgresVecIndex({ ...opts, url: db.url });
  indexes.push(index);
  inTest?.push(index);
  databases.set(index, db);
  return index;
}

afterAll(async () => {
  for (const i of indexes.splice(0)) await i.close().catch(() => undefined);
  for (const db of toDrop.splice(0)) await db.drop().catch(() => undefined);
  databases.clear();
});

/**
 * Rows straight out of the index's database, past the index's own code:
 * what is stored, not what a query returns. Replaces reading the SQLite
 * file directly.
 */
export async function rowsOf<T = Record<string, unknown>>(
  of: PostgresVecIndex,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const db = databases.get(of);
  if (!db) throw new Error("rowsOf: index not made by pgIndex");
  const c = new pg.Client({ connectionString: db.url });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows as T[];
  } finally {
    await c.end();
  }
}
