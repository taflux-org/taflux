import { defineConfig } from "vitest/config";

/**
 * The test searches (`pnpm --filter @taflux/mcp-server test:search-quality`;
 * docs/graveyard/entwurf/demo-ausbau.md#tfx-2e9b7f0, point 6). Not part of
 * `pnpm test`: it builds the large demo and reads it with the real models
 * on this machine, which takes minutes and needs both models running.
 *
 * TAFLUX_EMBEDDER=hashing is for the demo's own build only (its write
 * paths start no model); the measurement builds its embedder and reranker
 * from its own settings (test/quality/search.quality.ts, `modelEnv`).
 */
export default defineConfig({
  test: {
    include: ["test/quality/**/*.quality.ts"],
    environment: "node",
    globalSetup: ["test/pg.global-setup.ts"],
    testTimeout: 600_000,
    hookTimeout: 3_600_000,
    env: {
      TAFLUX_EMBEDDER: "hashing",
    },
  },
});
