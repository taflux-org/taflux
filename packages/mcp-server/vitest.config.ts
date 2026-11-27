import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // The demo «Ingenieurbüro», built once as test material.
    // PostgreSQL is required, never skipped (Entscheid 17, 2026-11-20):
    // without it the run stops here, with the start instructions.
    globalSetup: ["test/pg.global-setup.ts", "test/kgi-tree.global-setup.ts"],
    // One index service per repository, in the test process.
    setupFiles: ["test/index-harness.setup.ts"],
    testTimeout: 20000,
    hookTimeout: 20000,
    env: {
      // Tests run offline: use the deterministic hashing embedder, never Ollama.
      TAFLUX_EMBEDDER: "hashing",
    },
  },
});
