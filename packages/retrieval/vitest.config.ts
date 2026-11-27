import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // PostgreSQL is required, never skipped (Entscheid 17, 2026-11-20).
    globalSetup: ["test/pg.global-setup.ts"],
    testTimeout: 20000,
    hookTimeout: 20000,
  },
});
