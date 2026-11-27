import pg from "pg";

/**
 * PostgreSQL for tests (decided 2026-11-20, docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69, Entscheide 4 and 17).
 *
 * Why this exists: SQLite is gone. Every test that needs an index runs
 * against the same PostgreSQL the deployment uses (image docker/postgres,
 * with pgvector, pg_search and pg_trgm). Until 2026-11-20 the tests ran
 * against SQLite in memory and skipped the PostgreSQL half when
 * TAFLUX_TEST_PG_URL was unset — 138 tests, among them the second run of the
 * leak attempts, and a run without a database looked green.
 *
 * WHO uses it: the test setup of each package (vitest globalSetup) and the
 * tests themselves. Never production code: the entry point is
 * `@taflux/retrieval/testing`, which no server module imports.
 *
 * WHAT happens: once per test run, `prepareTestTemplate` makes sure the
 * template database `taflux_test_template` exists with the three extensions.
 * Each test then gets its own empty database as a copy of it
 * (`freshTestDatabase`, `CREATE DATABASE … TEMPLATE`), so tests never see
 * each other's rows. Measured 2026-11-20: about 0.07 s to create, 0.06 s to
 * drop (entwurf §1.3). One database per test rather than one schema per
 * test: the reading roles of ADR 0022 are per database.
 */

/** The name of the environment variable, shown in every message. */
export const TEST_PG_ENV = "TAFLUX_TEST_PG_URL";

/** The database every test database is copied from. */
export const TEST_TEMPLATE_DB = "taflux_test_template";

const HOW_TO_START = [
  "Start the test database once, then set the variable:",
  "  docker compose -f compose.dev.yaml up -d --wait",
  `  export ${TEST_PG_ENV}=postgres://postgres:test@127.0.0.1:55432/taflux_test`,
  "(TEST.md, «Vollständiger Lauf mit PostgreSQL»)",
].join("\n");

/**
 * The URL of the test server's admin database. Throws when unset: a test
 * that needs PostgreSQL fails, it is never skipped (Entscheid 17). Skipping
 * was the old behaviour; it let a run without a database pass.
 */
export function testPgUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env[TEST_PG_ENV]?.trim();
  if (!url) {
    throw new Error(
      `${TEST_PG_ENV} is not set: the tests need PostgreSQL and do not ` +
        `skip without it.\n${HOW_TO_START}`,
    );
  }
  return url;
}

/** The same server, another database. */
export function testPgUrlFor(db: string, base: string = testPgUrl()): string {
  const u = new URL(base);
  u.pathname = `/${db}`;
  return u.toString();
}

/**
 * Creates the template database if it is missing. Called once per run from
 * the globalSetup of each package. Fails with the start instructions when
 * the server cannot be reached, so the first line of a red run says what is
 * missing instead of a hundred "connection refused".
 */
export async function prepareTestTemplate(
  base: string = testPgUrl(),
): Promise<void> {
  const admin = new pg.Client({ connectionString: base });
  try {
    await admin.connect();
  } catch (err) {
    throw new Error(
      `${TEST_PG_ENV} names ${redact(base)}, but no PostgreSQL answers ` +
        `there (${(err as Error).message}).\n${HOW_TO_START}`,
    );
  }
  try {
    // Two packages may run their setup at the same time; the advisory lock
    // keeps the second from creating the template while the first does.
    await admin.query("SELECT pg_advisory_lock(hashtext($1))", [
      TEST_TEMPLATE_DB,
    ]);
    const exists = await admin.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [TEST_TEMPLATE_DB],
    );
    if (exists.rowCount === 0) {
      await admin.query(`CREATE DATABASE ${TEST_TEMPLATE_DB}`);
      const t = new pg.Client({
        connectionString: testPgUrlFor(TEST_TEMPLATE_DB, base),
      });
      await t.connect();
      try {
        // pgvector first: pg_search does not need it, the index does.
        await t.query("CREATE EXTENSION IF NOT EXISTS vector");
        await t.query("CREATE EXTENSION IF NOT EXISTS pg_search");
        await t.query("CREATE EXTENSION IF NOT EXISTS pg_trgm");
      } finally {
        // A template with an open connection cannot be copied.
        await t.end();
      }
      await admin.query(
        `ALTER DATABASE ${TEST_TEMPLATE_DB} WITH IS_TEMPLATE true`,
      );
    }
  } finally {
    await admin
      .query("SELECT pg_advisory_unlock(hashtext($1))", [TEST_TEMPLATE_DB])
      .catch(() => undefined);
    await admin.end();
  }
}

/** One test's own database. */
export interface TestDatabase {
  name: string;
  url: string;
  /** Drops it, ending every connection still open on it. */
  drop: () => Promise<void>;
}

let counter = 0;

/**
 * A new, empty database with the extensions in place, for one test. The
 * name carries the process id and a counter, so files running side by side
 * never collide.
 */
export async function freshTestDatabase(
  prefix = "t",
  base: string = testPgUrl(),
): Promise<TestDatabase> {
  counter += 1;
  const tag = `${process.pid}_${counter}_${Math.random().toString(36).slice(2, 6)}`;
  const name = `taflux_${prefix.replace(/[^a-z0-9_]/g, "_")}_${tag}`.slice(0, 63);
  const admin = new pg.Client({ connectionString: base });
  await admin.connect();
  try {
    await admin.query(
      `CREATE DATABASE ${name} TEMPLATE ${TEST_TEMPLATE_DB}`,
    );
  } finally {
    await admin.end();
  }
  return {
    name,
    url: testPgUrlFor(name, base),
    drop: async () => {
      const c = new pg.Client({ connectionString: base });
      await c.connect();
      try {
        await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await c.end();
      }
    },
  };
}

function redact(url: string): string {
  try {
    const u = new URL(url);
    if (u.password) u.password = "***";
    return u.toString();
  } catch {
    return "(unreadable URL)";
  }
}
