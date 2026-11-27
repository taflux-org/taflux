import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { GlobalSetupContext } from "vitest/node";

import { generateDemo } from "../src/demo/generate.js";
import { KGI_SCENARIO } from "../src/demo/fixture-ingenieurbuero.js";

/**
 * The demo «Ingenieurbüro» as test material, built once per test run
 * (about 15 s) instead of once per test file. Tests copy the tree
 * (`inject("kgiTree")`, without `.git`) and start their own history.
 *
 * Until 2026-11-18 tests copied the older demo, checked in as
 * `docs/example-repo`; removed with the roles (ADR 0014).
 */
export default async function setup({
  provide,
}: GlobalSetupContext): Promise<() => Promise<void>> {
  const dir = await mkdtemp(join(tmpdir(), "taflux-kgi-tree-"));
  await generateDemo(join(dir, "repo"), KGI_SCENARIO);
  await cp(join(dir, "repo"), join(dir, "tree"), {
    recursive: true,
    filter: (src) => !/(^|\/)\.git(\/|$)/.test(src.slice(dir.length)),
  });
  provide("kgiTree", join(dir, "tree"));
  // The same demo with its history (2026-11-22): until then five test
  // files ran `generateDemo` themselves, about 15 s each, for exactly
  // this repository (the demo is deterministic, demo-ingenieurbuero.test.ts
  // holds that). They copy it now (`copyKgiRepo`, helpers.ts).
  provide("kgiRepo", join(dir, "repo"));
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
