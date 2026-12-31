#!/usr/bin/env node
/**
 * The leak attempts (`pnpm test:leak`), against PostgreSQL: every
 * repository a test builds gets an index service with a fresh database per
 * trust space, as in the deployment (test/index-harness.setup.ts).
 *
 * One run, PostgreSQL only (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md
 * §1.3, Entscheide 4 and 17); without TAFLUX_TEST_PG_URL it fails, because
 * a skipped run looks like a passed one.
 *
 * With `--report <file>` nothing runs: `pnpm test` has just run the same files
 * with the same settings, and its report (Vitest, JSON) says how they ended.
 * scripts/checks.sh and the Docker build do so, to run them once and not
 * twice. The CI runs them.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The leak test files. The Docker build and the CI fail if one of them fails.
 */
const LEAK_FILES = [
  "m4b-leak-attempts",
  "m4b-classify",
  "m4b-trust-spaces",
  "m4b-profiles",
  "m4b-delivery",
  "m4b-reranker",
  // Teil B of docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md:
  // the database of a filtering space holds nothing it does not admit,
  // the inbox repository runs nothing inside, and the endpoint without the
  // folder has no path to the main repository.
  "cloud-guards",
  "inbox-repo",
  "cloud-folderless",
  // docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md, Teile A and B: moving and
  // superseding name nothing of a bundle the person may
  // not read, and never write a file she may not change.
  "bundle-edges-leak",
  // Confirming reads and writes nothing in a bundle the person may not
  // read (Teil C).
  "edge-confirmation",
  // The list of open edges names only edges whose owner file the person
  // may confirm in and whose far end she may read; deciding one needs
  // confirmer at the owner (C5, settle_relation).
  "edge-proposals",
  // A request for an exception shows the one section to whoever may
  // approve it and nothing else of its bundle; only the approval paths
  // write the approval (ADR 0047, E1).
  "exceptions",
  // Naming the successor of a superseded section: one she may not read is
  // refused like one that does not exist, and the open note never names it.
  "superseded-by",
  // A rule whose exception the cloud endpoint does not hold (ADR 0114): it
  // learns a number at most, at L0 nothing, and its database holds no id,
  // title or file of the other side.
  "precedence-not-here",
  // The language model of the edge suggestions at a provider (ADR 0111):
  // no text leaves without the consent of the closed trust space, and never
  // one in quarantine or from an excluded bundle.
  "suggester-external",
  // The embedding model at a provider (ADR 0120): no text goes there without
  // the consent of the knowledge base, and «local» cannot be on the internet.
  "embedder-external",
  // Quarantine (ADR 0128): no tool of an agent hands out its text, title or
  // id, and none changes or deletes it.
  "quarantine-agent",
  // What an agent learns of whole notes and edges (ADR 0133): nothing that
  // waits in quarantine, nothing of a bundle the person may not read.
  "agent-notes",
  // Reading sections by address (ADR 0130): at the cloud endpoint only from
  // its own database; not admitted and not existing look the same.
  "read-sections",
];

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");

function run(label, extraArgs, env) {
  console.log(`\n=== test:leak — ${label} ===\n`);
  const r = spawnSync("pnpm", ["exec", "vitest", "run", ...extraArgs, ...LEAK_FILES], {
    cwd: pkg,
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  return r.status ?? 1;
}

// Entscheid 17: without PostgreSQL the leak attempts FAIL, before anything
// runs. A skipped run that exits 0 would make a CI job and a local run
// without a database green although the attempts never ran.
/** The exit code from a report. Whatever is not certainly passed is a failure. */
function readReport(path) {
  let results;
  try {
    results = JSON.parse(readFileSync(path, "utf8")).testResults;
  } catch (err) {
    console.error(`FAIL  no readable report of the tests (${err.message}). Run: pnpm test:leak`);
    return 1;
  }
  let passed = 0;
  let failed = 0;
  for (const name of LEAK_FILES) {
    const file = results.find((r) => basename(r.name) === `${name}.test.ts`);
    const tests = file?.assertionResults ?? [];
    if (tests.length === 0 || file.status !== "passed") {
      console.error(`FAIL  ${name}: ${tests.length === 0 ? "did not run" : "failed"}`);
      if (tests.every((t) => t.status === "passed")) failed++;
    }
    for (const t of tests) {
      if (t.status === "passed") passed++;
      else {
        failed++;
        console.error(`FAIL  ${name} > ${t.fullName} (${t.status})`);
      }
    }
  }
  const counts = failed > 0 ? `${failed} failed | ${passed} passed` : `${passed} passed`;
  console.log(
    `      Tests  ${counts} (${failed + passed}) in ${LEAK_FILES.length} files, read from the run of pnpm test`,
  );
  return failed > 0 ? 1 : 0;
}

const at = process.argv.indexOf("--report");
if (at >= 0) process.exit(readReport(process.argv[at + 1]));

const url = process.env.TAFLUX_TEST_PG_URL?.trim();
if (!url) {
  console.error(
    "\n=== test:leak — PostgreSQL: MISSING (fehlt) ===\n" +
      "TAFLUX_TEST_PG_URL is not set: the leak attempts need PostgreSQL " +
      "and are not skipped without it.\n" +
      "  docker compose -f docker/compose/compose.dev.yaml up -d --wait\n" +
      "  export TAFLUX_TEST_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_test\n",
  );
  process.exit(1);
}

process.exit(run("PostgreSQL", [], {}));
