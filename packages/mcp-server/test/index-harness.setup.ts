import { afterAll } from "vitest";

import { installTestIndexHarness } from "../src/indexer/test-harness.js";

/**
 * Every server a test builds gets its index from an index service in the
 * test process, one per repository, with a fresh database per trust space
 * (decided 2026-11-20, docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69). Until
 * then every server built its own SQLite index in memory — a way to write
 * an index the deployment does not have.
 */
const harness = installTestIndexHarness();

afterAll(async () => {
  await harness.closeAll();
});
