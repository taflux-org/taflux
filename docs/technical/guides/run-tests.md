---
type: Guide
title: "Run the tests"
description: "How to run the five checks, single tests and the measurements."
tags: [guide, tests, development]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-27T08:00:00Z" }
x-doc-code:
  - scripts/pruefungen.sh
  - package.json
  - docker/compose/compose.dev.yaml
  - packages/mcp-server/package.json
  - packages/mcp-server/src/indexer/test-harness.ts
  - packages/mcp-server/test/load/write.load.ts
  - packages/mcp-server/test/live/agent-reads.live.ts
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
the script names the log file. At the end of the tests, it shows the ten slowest test files; `laufzeiten.log` in the
same folder lists the time of every file and every test.

The leak tests are part of `pnpm test`. The script does not run them a second time: it reads from the report how they
ended, and shows them as a check of their own. A leak test that did not run counts as failed.

A run that is aborted leaves its test databases behind. If there are more than five, the script says so at the start and
names the command that removes them. The demos have databases of their own and are not affected.

On a Mac, put `caffeinate -i` in front, so that it does not go to sleep.

**Passed means exit code 0.** A run that reports passed tests but ends with exit code 1 has failed.

Settings from your terminal that begin with `TAFLUX_VECTOR_` also affect the tests. The script shows
them at the start. It sets the language of the word search (`TAFLUX_FTS_*`) itself, but **a single test
started by hand also takes `TAFLUX_FTS_*` from the terminal**.

## Single tests

The tests need PostgreSQL. Without it, they fail at once with a message:

```bash
docker compose -f docker/compose/compose.dev.yaml up -d --wait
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
- **Two kinds of test data.** Most tests build a small knowledge base themselves (`test/helpers.ts` in
  `mcp-server`). The others work on a copy of the demo, which is built once per run.

## Longer runs, only when needed

| Command (after `pnpm --filter @taflux/mcp-server`) | When | Duration |
| --- | --- | --- |
| `test:load` | after changes that could make reading or writing slower | some minutes |
| `test:demo` | after changes to the texts or the generator of the demo | about 16 minutes |
| `test:search-quality` | after changes to the search or the models; needs both real models | – |
| `test:live` | after changes to the sign-in of agents or to the encrypted log; needs the running demo with Rauthy | a few seconds |

### Build the large demo

`test:demo` builds the demo twice and checks that both are the same. It shows nothing for several minutes.
That is normal.

The demo contains articles from Wikipedia, which are in Git. Only fetch them again if the list of
categories has changed. This takes 20 to 30 minutes and must not run at the same time as the tests:

```bash
rm -r packages/mcp-server/demo/fachwissen
node packages/mcp-server/scripts/fachwissen-holen.mjs
```

### Look at the quality of the search

`test:search-quality` neither passes nor fails. It shows for each query where the expected section
appears, without and with the reranker. [Both models](run-the-models-on-a-mac.md) must be running:

```bash
export TAFLUX_MODEL_API_KEY=$(cat ~/models/qwen3/api-keys.txt)
pnpm --filter @taflux/mcp-server test:search-quality
```

The table is then also in `/tmp/suchqualitaet.md`. The database with the computed vectors stays for the
next run. `TAFLUX_QUALITY_FRESH=1` creates it again.

### Let an agent sign in at a running installation

`test:live` signs in at Rauthy as a person of the demo, lets an agent read, and prints which sections it received. [Try out
sign-in and the encrypted log](../quality/try-out-an-agent.md) says what it needs and what to compare.

### Measure the editor

The target is less than 100 ms for each step with 2,000 notes:

```bash
for n in 200 1000 2000; do
  TAFLUX_MEASURE_SKIP_BEFORE=1 TAFLUX_MEASURE_NOTES=$n \
    pnpm --filter @taflux/mcp-server exec vitest run \
    --config vitest.load.config.ts test/load/editor-start.load.ts
done
```

With `TAFLUX_MEASURE_NOTES=20000`, a run takes about three minutes. There, only the review list has a limit of
its own: less than 1 second.

### Measure writing with many notes

This compares a small knowledge base with one that has 10,000 notes. It takes about 3 minutes:

```bash
TAFLUX_LOAD_WRITE_NOTES=10000 TAFLUX_LOAD_WRITE_ROUNDS=2 \
  pnpm --filter @taflux/mcp-server exec vitest run \
  --config vitest.load.config.ts test/load/write.load.ts
```

For each step, the output shows three times:

| Name | Time until |
| --- | --- |
| `answer` | the call answers; the commit is made |
| `directory` | the lists of the editor know the change |
| `search` | the search finds the new word |

The first round is listed separately, because a server that has just started is slower. The times depend on
the computer, so no limit is checked. Only the comparison says something: small with large, or before with
after a change.

`TAFLUX_LOAD_WRITE_SMALL` changes the size of the small knowledge base (default 20 notes).

For the largest one, see [Measure with 1,000,000 notes](../quality/large-measurement.md).

## Tests in the Docker build

The build of the image also runs the tests. By hand:

```bash
docker build -t taflux-pg-test docker/postgres
docker build --build-context pg=docker-image://taflux-pg-test .
```

## Clean up

```bash
docker compose -f docker/compose/compose.dev.yaml down
unset TAFLUX_TEST_PG_URL
```

## See also

- [Quality](../quality/quality.md)
- [Set up taflux for development](development-setup.md)
- [Measure with 1,000,000 notes](../quality/large-measurement.md)
- [Try out sign-in and the encrypted log](../quality/try-out-an-agent.md)
- [Change the code](change-the-code.md)
- [Update the dependencies](update-the-dependencies.md)
