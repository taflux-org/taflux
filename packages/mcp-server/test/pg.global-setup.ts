import { prepareTestTemplate } from "@taflux/retrieval/testing";

/**
 * Once per run: PostgreSQL must answer, and the template database for the
 * per-test databases must exist (Entscheid 17). Without
 * a database the run fails here with the start instructions.
 */
export default async function setup(): Promise<void> {
  await prepareTestTemplate();
}
