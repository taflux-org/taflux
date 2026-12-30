import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inject } from "vitest";

/**
 * The demo «Ingenieurbüro» with its history, built once per test run by the
 * first file that asks for it; the others wait for it. Building it takes
 * many seconds and starts git more than a thousand times. A run that needs
 * no demo builds none, so this is not in the global setup, which only makes
 * the folder (kgi-dir.global-setup.ts).
 *
 * Returns the folder of the repository. Nobody writes into it: a test works
 * on a copy.
 */
export async function kgiRepo(): Promise<string> {
  const dir = inject("kgiDir");
  const repo = join(dir, "repo");
  const done = join(dir, "done");
  try {
    // Only one process can create the folder: that one builds.
    mkdirSync(join(dir, "building"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    while (!existsSync(done)) await new Promise((r) => setTimeout(r, 100));
    const failed = readFileSync(done, "utf8");
    if (failed) throw new Error(`the demo could not be built: ${failed}`);
    return repo;
  }
  let failed = "";
  try {
    // By path: see demo-quarantine.integration.test.tsx.
    const fromHere = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));
    const { generateDemo } = (await import(/* @vite-ignore */ fromHere("../../mcp-server/src/demo/generate.js"))) as {
      generateDemo: (root: string) => Promise<unknown>;
    };
    await generateDemo(repo);
  } catch (err) {
    failed = String(err);
    throw err;
  } finally {
    // Also after a failure, so that the others do not wait in vain.
    writeFileSync(done, failed);
  }
  return repo;
}
