import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // The demo «Ingenieurbüro» and the repository of `makeBundle`, each
    // built once as test material.
    // PostgreSQL is required, never skipped (Entscheid 17):
    // without it the run stops here, with the start instructions.
    globalSetup: ["test/pg.global-setup.ts", "test/kgi-tree.global-setup.ts", "test/bundle-repo.global-setup.ts"],
    // One index service per repository, in the test process.
    setupFiles: ["test/index-harness.setup.ts"],
    // The «after» hooks in the order they were registered, the setup file's
    // first: the index services close before a test file deletes its
    // repository. With the default («stack», reversed) a pass could still
    // run in a repository being deleted and write into it («ENOTEMPTY»,
    // exceptions.test.ts with ADR 0067).
    sequence: { hooks: "list" },
    testTimeout: 20000,
    hookTimeout: 20000,
    env: {
      // Tests run offline: use the deterministic hashing embedder, never Ollama.
      TAFLUX_EMBEDDER: "hashing",
      // git's housekeeping after a commit (`gc --auto`, `maintenance run
      // --auto`, ADR 0062) runs in the background, not awaited, and may still
      // write into .git/objects while a test deletes its repository:
      // «ENOTEMPTY» in the cleanup, at random. Off for every git the tests
      // and the servers they build start (git reads GIT_CONFIG_* from the
      // environment), instead of in each test file that creates a
      // repository. git-maintenance.test.ts runs the housekeeping
      // explicitly and is not affected.
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: "gc.auto",
      GIT_CONFIG_VALUE_0: "0",
      GIT_CONFIG_KEY_1: "maintenance.auto",
      GIT_CONFIG_VALUE_1: "false",
    },
  },
});
