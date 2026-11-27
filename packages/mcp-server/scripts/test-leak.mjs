#!/usr/bin/env node
/**
 * The leak attempts (`pnpm test:leak`), against PostgreSQL: every
 * repository a test builds gets an index service with a fresh database per
 * trust space, as in the deployment (test/index-harness.setup.ts).
 *
 * History: until 2026-11-19 against SQLite only; from 2026-11-19 a second
 * run against PostgreSQL when TAFLUX_TEST_PG_URL was set (one file after
 * the other, all endpoints rebuilding one shared database), skipped
 * without it. Since 2026-11-20 (docs/entwurf/cloud-endpunkt-und-verzeichnis.md
 * §1.3, Entscheide 4 and 17) one run, PostgreSQL only, and without the
 * variable it fails: SQLite is gone, and a skipped half looked like a
 * passed one.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The leak test files. Until 2026-11-19 they stood in the `test:leak` line
 * of the root package.json; the Dockerfile and the CI run `pnpm test:leak`.
 */
const LEAK_FILES = [
  "m4b-leak-attempts",
  "m4b-classify",
  "m4b-trust-spaces",
  "m4b-profiles",
  "m4b-delivery",
  "m4b-reranker",
  // Since 2026-11-20 (Teil B of docs/entwurf/cloud-endpunkt-und-verzeichnis.md):
  // the database of a filtering space holds nothing it does not admit,
  // the inbox repository runs nothing inside, and the endpoint without the
  // folder has no path to the main repository.
  "cloud-guards",
  "inbox-repo",
  "cloud-folderless",
  // Since 2026-11-26 (docs/entwurf/kanten-ueber-bundle-grenzen.md, Teile A
  // and B): moving and superseding name nothing of a bundle the person may
  // not read, and never write a file she may not change.
  "bundle-edges-leak",
  // Confirming reads and writes nothing in a bundle the person may not
  // read (Teil C).
  "edge-confirmation",
  // The list of open edges names only edges whose owner file the person
  // may confirm in and whose far end she may read; deciding one needs
  // confirmer at the owner (C5, settle_relation, 2026-11-26).
  "edge-proposals",
  // A request for an exception shows the one section to whoever may
  // approve it and nothing else of its bundle; only the approval paths
  // write the approval (ADR 0047, E1).
  "exceptions",
];

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");

function run(label, extraArgs, env) {
  console.log(`\n=== test:leak — ${label} ===\n`);
  const r = spawnSync(
    "pnpm",
    ["exec", "vitest", "run", ...extraArgs, ...LEAK_FILES],
    { cwd: pkg, stdio: "inherit", env: { ...process.env, ...env } },
  );
  return r.status ?? 1;
}

// Decided 2026-11-20 (Entscheid 17): without PostgreSQL the leak attempts
// FAIL, before anything runs. Until then the PostgreSQL half printed
// "SKIPPED" and exited 0 — a CI job and a local run without a database
// were green although half of the attempts never ran.
const url = process.env.TAFLUX_TEST_PG_URL?.trim();
if (!url) {
  console.error(
    "\n=== test:leak — PostgreSQL: MISSING (fehlt) ===\n" +
      "TAFLUX_TEST_PG_URL is not set: the leak attempts need PostgreSQL " +
      "and are not skipped without it.\n" +
      "  docker compose -f compose.dev.yaml up -d --wait\n" +
      "  export TAFLUX_TEST_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_test\n",
  );
  process.exit(1);
}

process.exit(run("PostgreSQL", [], {}));
