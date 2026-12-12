import { describe, it, expect, afterEach } from "vitest";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import {
  gitMaintenanceAt,
  nightlyGitMaintenance,
  runGitMaintenance,
} from "../src/git-maintenance.js";

const run = promisify(execFile);

/**
 * git's housekeeping at night instead of after every commit
 * (git-maintenance.ts): with TAFLUX_GIT_MAINTENANCE_AT set, writers leave
 * out the housekeeping after commits and the editor's server runs it at
 * night under the write lock; unset, everything stays as before.
 */

let dir: string | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("the housekeeping runs at night instead of after commits", () => {
  it("only when TAFLUX_GIT_MAINTENANCE_AT names a time; a wrong time stops the start", () => {
    // Unset: as before, after each commit.
    expect(gitMaintenanceAt({})).toBeUndefined();
    expect(nightlyGitMaintenance({})).toBe(false);
    // Set: at night, and not after commits.
    expect(gitMaintenanceAt({ TAFLUX_GIT_MAINTENANCE_AT: "02:30" })).toBe("02:30");
    expect(nightlyGitMaintenance({ TAFLUX_GIT_MAINTENANCE_AT: "02:30" })).toBe(true);
    // A wrong time would switch off the housekeeping after commits and
    // never run the nightly one: refused.
    expect(() => gitMaintenanceAt({ TAFLUX_GIT_MAINTENANCE_AT: "2:30" })).toThrow(/HH:MM/);
    expect(() => gitMaintenanceAt({ TAFLUX_GIT_MAINTENANCE_AT: "25:00" })).toThrow(/HH:MM/);
  });

  it("one night's run: under the write lock, a commit graph with path filters, loose objects packed", async () => {
    dir = await mkdtemp(join(tmpdir(), "taflux-maint-"));
    const git = async (args: string[]) =>
      (await run("git", ["-C", dir!, ...args], { encoding: "utf8" })).stdout;
    await git(["init", "-q"]);
    await git(["config", "gc.auto", "0"]);
    await git(["config", "maintenance.auto", "false"]);
    for (const n of [1, 2, 3]) {
      await writeFile(join(dir, `n${n}.md`), `note ${n}\n`);
      await git(["add", "-A"]);
      await git(["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", `c${n}`]);
    }
    const inPack = async () =>
      Number(/in-pack: (\d+)/.exec(await git(["count-objects", "-v"]))![1]);
    expect(await inPack()).toBe(0);

    let locked = 0;
    await runGitMaintenance(dir, {
      run: async <T>(fn: () => Promise<T>) => {
        locked += 1;
        return fn();
      },
    });
    expect(locked).toBe(1);
    expect(existsSync(join(dir, ".git", "objects", "info", "commit-graphs", "commit-graph-chain"))).toBe(true);
    await git(["commit-graph", "verify"]);
    expect(await inPack()).toBeGreaterThan(0);
  });
});
