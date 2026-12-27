import { defineConfig } from "vitest/config";

/**
 * Tries out a deployment that is running (`pnpm --filter @taflux/mcp-server
 * test:live`). Not part of `pnpm test`: it needs the demo «Mini-Firma» in
 * Docker Compose, with Rauthy.
 */
export default defineConfig({
  test: {
    include: ["test/live/**/*.live.ts"],
    environment: "node",
    testTimeout: 60_000,
    // What it prints is the result to compare with: line by line, without
    // the name of the test above each one.
    disableConsoleIntercept: true,
  },
});
