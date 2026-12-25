# taflux — Tests

The complete guide is [Run the tests](docs/technical/guides/run-tests.md). [Quality](docs/technical/quality/quality.md)
explains what the checks are for.

## All five checks

Once, before the first run:

```bash
pnpm install
pnpm --filter @taflux/editor exec playwright install chromium
```

Then:

```bash
caffeinate -i bash scripts/pruefungen.sh
```

Expected at the end: `ALLE FÜNF GRÜN` (all five passed). The script starts the test database itself. The first
start builds its image, which takes 10 to 30 minutes. `caffeinate` exists only on a Mac; leave it out on Linux.

## The test database

The tests need PostgreSQL 18 with `vector`, `pg_search` and `pg_trgm`. Without it, they fail at once. For
single tests, start it by hand:

```bash
docker compose -f compose.dev.yaml up -d --wait
export TAFLUX_TEST_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_test
```

## Where the former sections are

This file used to contain everything in German. Older documents and comments in the code still refer to these
sections:

| Former section | Now |
| --- | --- |
| 1. Die fünf Prüfungen | [Quality](docs/technical/quality/quality.md#five-checks) |
| Demo, Prüf-Suchen · 1.1 Messen: jeder Schritt im Editor · 1.2 Messen: Schreiben bei grossem Bestand | [Run the tests](docs/technical/guides/run-tests.md#longer-runs-only-when-needed) |
| 1.3 Messen: Planungsgrösse 1 000 000 Notizen | [Measure with 1,000,000 notes](docs/technical/quality/large-measurement.md) |
| 2. PostgreSQL ist Pflicht · 3. Vollständiger Lauf mit PostgreSQL (3.1 to 3.4) | above, and [Run the tests](docs/technical/guides/run-tests.md) |
| 4. Was die Tests als Prüfmaterial nehmen | [Run the tests](docs/technical/guides/run-tests.md#good-to-know-when-writing-a-test) |
| 5. Was noch nicht geprüft wird | [Quality](docs/technical/quality/quality.md#not-measured-or-tested) |
| 6. Prüfung im Docker-Bau | [Run the tests](docs/technical/guides/run-tests.md#tests-in-the-docker-build) |
