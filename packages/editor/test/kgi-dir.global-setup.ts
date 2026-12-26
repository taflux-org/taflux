import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestProject } from "vitest/node";

/** An empty folder per test run, for the demo several files share (kgi-repo.ts). */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const dir = await mkdtemp(join(tmpdir(), "taflux-editor-kgi-"));
  project.provide("kgiDir", dir);
  return () => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

declare module "vitest" {
  export interface ProvidedContext {
    kgiDir: string;
  }
}
