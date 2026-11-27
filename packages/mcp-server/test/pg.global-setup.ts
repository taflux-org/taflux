import { prepareTestTemplate } from "@taflux/retrieval/testing";

/**
 * Once per run: PostgreSQL must answer, and the template database for the
 * per-test databases must exist (decided 2026-11-20, Entscheid 17). Without
 * a database the run fails here with the start instructions. Until
 * 2026-11-20 the PostgreSQL tests were skipped instead, and a run without
 * a database passed.
 */
export default async function setup(): Promise<void> {
  await prepareTestTemplate();
}
