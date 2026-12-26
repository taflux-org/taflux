import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { TestProject } from "vitest/node";
import { seedBundle } from "./seed-bundle.js";

/**
 * The small repository most tests start from, built once per test run.
 * `makeBundle` (helpers.ts) copies it: building it takes seven git
 * processes, and several hundred tests want one.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const dir = await mkdtemp(join(tmpdir(), "taflux-bundle-repo-"));
  await seedBundle(dir);
  // git's example hooks: never run, and more files than the rest of `.git`.
  const hooks = join(dir, ".git", "hooks");
  for (const name of await readdir(hooks).catch(() => [])) {
    if (name.endsWith(".sample")) await rm(join(hooks, name));
  }
  project.provide("bundleRepo", dir);
  return async () => {
    await rm(dir, { recursive: true, force: true });
  };
}

declare module "vitest" {
  export interface ProvidedContext {
    bundleRepo: string;
  }
}
