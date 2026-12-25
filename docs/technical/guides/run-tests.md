---
type: Guide
title: "Run the tests"
description: "How to run the five checks, single tests and the measurements."
tags: [guide, tests, development]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T10:30:00Z" }
x-doc-code:
  - scripts/pruefungen.sh
  - package.json
  - compose.dev.yaml
  - packages/mcp-server/package.json
  - packages/mcp-server/src/indexer/test-harness.ts
  - packages/mcp-server/test/load/write.load.ts
---

# Run the tests

**Goal:** Find out whether a change breaks something. [Quality](../quality/quality.md) explains what
the checks are for.

## Once: prepare

taflux must be [built](development-setup.md). The browser tests also need Chromium:

```bash
pnpm --filter @taflux/editor exec playwright install chromium
```

## All five checks

```bash
bash scripts/pruefungen.sh
```

Expected at the end: `ALLE FÜNF GRÜN` (all five passed). The script starts the database for the
tests, builds taflux and runs the checks one after the other. If one fails, the others still run, and
the script names the log file.

On a Mac, put `caffeinate -i` in front, so that it does not go to sleep.

**Passed means exit code 0.** A run that reports passed tests but ends with exit code 1 has failed.

Settings from your terminal that begin with `TAFLUX_VECTOR_` also affect the tests. The script shows
them at the start.

## Single tests

The tests need PostgreSQL. Without it, they fail at once with a message:

```bash
docker compose -f compose.dev.yaml up -d --wait
export TAFLUX_TEST_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_test
```

| What | Command |
| --- | --- |
| one package | `pnpm --filter @taflux/retrieval test` |
| one file | `pnpm --filter @taflux/mcp-server exec vitest run test/indexer.test.ts` |
| one test by its name | add `-t "part of the name"` |
| types only | `pnpm typecheck` |
| leak tests only | `pnpm test:leak` |
| browser tests only | `pnpm --filter @taflux/editor test:e2e` |

Run `pnpm build` first if you have changed another package. The packages read each other in their
built version.

## Good to know when writing a test

- **Every test gets a database of its own.** It is a copy of a template and is deleted afterwards. So
  no test sees the data of another one.
- **The index service runs inside the test.** After a commit, it reads the change by itself. A call
  through a server waits until it has finished. A test that opens the database itself must wait with
  `await testIndexHarness()!.settled(root)`.
- **Only committed files count.** A file that a test only writes into the folder is not in the search
  index.
- **There is no real model.** Vectors are calculated in a simple way that always gives the same result.

## Longer runs, only when needed

| Command (after `pnpm --filter @taflux/mcp-server`) | When | Duration |
| --- | --- | --- |
| `test:load` | after changes that could make reading or writing slower | some minutes |
| `test:demo` | after changes to the texts or the generator of the demo | about 16 minutes |
| `test:search-quality` | after changes to the search or the models; needs both real models | – |

`test:search-quality` neither passes nor fails. It shows for each query where the expected section
appears. The table is then also in `/tmp/suchqualitaet.md`.

### Measure the editor

The target is less than 100 ms for each step with 2,000 notes:

```bash
for n in 200 1000 2000; do
  TAFLUX_MEASURE_SKIP_BEFORE=1 TAFLUX_MEASURE_NOTES=$n \
    pnpm --filter @taflux/mcp-server exec vitest run \
    --config vitest.load.config.ts test/load/editor-start.load.ts
done
```

### Measure writing with many notes

This compares a small knowledge base with one that has 10,000 notes. It takes about 3 minutes:

```bash
TAFLUX_LOAD_WRITE_NOTES=10000 TAFLUX_LOAD_WRITE_ROUNDS=2 \
  pnpm --filter @taflux/mcp-server exec vitest run \
  --config vitest.load.config.ts test/load/write.load.ts
```

The times depend on the computer, so no limit is checked. Only the comparison says something: small
with large, or before with after a change.

[`TEST.md`](../../../TEST.md), section 1.3, describes how the large measurement with 1,000,000 notes was
done (in German).

## Clean up

```bash
docker compose -f compose.dev.yaml down
unset TAFLUX_TEST_PG_URL
```

## See also

- [Quality](../quality/quality.md)
- [Set up taflux for development](development-setup.md)
