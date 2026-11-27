import { defineConfig } from "vitest/config";

/**
 * The load test (`pnpm --filter @taflux/mcp-server test:load`). Not part of
 * `pnpm test`: it takes minutes, and its numbers depend on the machine. It
 * is there to measure before and after a change to the read or write path
 * (Übergabe 2026-11-09, §2 and §5).
 */
export default defineConfig({
  test: {
    include: ["test/load/**/*.load.ts"],
    environment: "node",
    testTimeout: 600_000,
    hookTimeout: 120_000,
    // One size at a time, so the two servers do not share the CPU.
    fileParallelism: false,
    env: {
      TAFLUX_EMBEDDER: "hashing",
    },
  },
});
