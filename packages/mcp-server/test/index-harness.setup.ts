import { afterAll, afterEach } from "vitest";

import { installTestIndexHarness } from "../src/indexer/test-harness.js";
import { stalenessSettled } from "../src/staleness-log.js";

/**
 * Every server a test builds gets its index from an index service in the
 * test process, one per repository, with a fresh database per trust space
 * (docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69).
 */
const harness = installTestIndexHarness();

/**
 * A person's staleness search runs after the answer (ADR 0079). It ends
 * before a test deletes its repository (these hooks run first, `sequence:
 * hooks: list`) and before the index services close.
 */
afterEach(async () => {
  await stalenessSettled();
});

afterAll(async () => {
  await stalenessSettled();
  await harness.closeAll();
});
