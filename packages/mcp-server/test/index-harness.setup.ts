import { afterAll } from "vitest";

import { installTestIndexHarness } from "../src/indexer/test-harness.js";

/**
 * Every server a test builds gets its index from an index service in the
 * test process, one per repository, with a fresh database per trust space
 * (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69).
 */
const harness = installTestIndexHarness();

afterAll(async () => {
  await harness.closeAll();
});
