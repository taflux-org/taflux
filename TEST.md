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
docker compose -f docker/compose/compose.dev.yaml up -d --wait
export TAFLUX_TEST_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_test
```
