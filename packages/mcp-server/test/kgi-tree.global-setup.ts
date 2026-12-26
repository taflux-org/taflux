import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { TestProject } from "vitest/node";
import { KGI_SCENARIO } from "../src/demo/fixture-ingenieurbuero.js";
import { generateDemo } from "../src/demo/generate.js";
import { noHousekeeping } from "./seed-bundle.js";

/**
 * The demo «Ingenieurbüro» as test material, built once per test run
 * (about 15 s) instead of once per test file. Tests copy the tree
 * (`inject("kgiTree")`, without `.git`) and start their own history.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const dir = await mkdtemp(join(tmpdir(), "taflux-kgi-tree-"));
  await generateDemo(join(dir, "repo"), KGI_SCENARIO);
  await cp(join(dir, "repo"), join(dir, "tree"), {
    recursive: true,
    filter: (src) => !/(^|\/)\.git(\/|$)/.test(src.slice(dir.length)),
  });
  project.provide("kgiTree", join(dir, "tree"));
  // The same demo with its history, built once instead of about 15 s per
  // test file (the demo is deterministic, okf-native.test.ts
  // holds that). The tests copy it (`copyKgiRepo`, helpers.ts).
  await noHousekeeping(join(dir, "repo"));
  project.provide("kgiRepo", join(dir, "repo"));
  return async () => {
    await rm(dir, { recursive: true, force: true });
  };
}

declare module "vitest" {
  export interface ProvidedContext {
    kgiTree: string;
    kgiRepo: string;
  }
}
