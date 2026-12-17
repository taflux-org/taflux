import { defineConfig } from "vitest/config";

/**
 * The large demo (`pnpm --filter @taflux/mcp-server test:demo`;
 * docs/graveyard/entwurf/demo-ausbau.md#tfx-b9aaa0d, point 4). Not part of
 * `pnpm test`: it builds the demo through the regular write paths, which
 * takes minutes. Runs before handing back a change to the demo's text or
 * generator (docs/arbeitsweise.md#tfx-1635859).
 */
export default defineConfig({
  test: {
    include: ["test/demo/**/*.demo.ts"],
    environment: "node",
    globalSetup: ["test/pg.global-setup.ts"],
    setupFiles: ["test/index-harness.setup.ts"],
    // As vitest.config.ts: the index services close first.
    sequence: { hooks: "list" },
    testTimeout: 120_000,
    hookTimeout: 2_400_000,
    env: {
      TAFLUX_EMBEDDER: "hashing",
    },
  },
});
