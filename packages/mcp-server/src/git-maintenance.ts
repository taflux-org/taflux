import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { msUntil } from "./clock-time.js";
import type { WriteLock } from "./write-lock.js";

const run = promisify(execFile);

/**
 * git's housekeeping at night instead of after commits.
 *
 * Without this, git packs its objects after a commit on its own
 * (`git maintenance run --auto`), in the middle of the work: with many
 * commits a day it starts several times a day and competes with the next
 * write. With `TAFLUX_GIT_MAINTENANCE_AT` set:
 *
 *  - every process that writes the repository leaves out the housekeeping
 *    after a commit (`nightlyGitMaintenance`, read by `SystemGit`);
 *  - the editor's server, the one process that writes for people anyway,
 *    runs it once a night under the write lock, so no write runs at the
 *    same time (like the review cycle).
 *
 * Unset, everything stays as before. The repository's own configuration is
 * not changed: whoever runs git there by hand gets git's usual behaviour.
 */

/** `TAFLUX_GIT_MAINTENANCE_AT`, «HH:MM»; undefined when unset. */
export function gitMaintenanceAt(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const at = env["TAFLUX_GIT_MAINTENANCE_AT"]?.trim();
  if (!at) return undefined;
  // A wrong value stops the start: a housekeeping that silently never runs
  // would leave the objects unpacked for good, since the one after commits
  // is switched off as well.
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) {
    throw new Error(
      `TAFLUX_GIT_MAINTENANCE_AT must be a time «HH:MM» (00:00 to 23:59), not "${at}"`,
    );
  }
  return at;
}

/** Whether the housekeeping after a commit is left out (it runs at night). */
export function nightlyGitMaintenance(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(env["TAFLUX_GIT_MAINTENANCE_AT"]?.trim());
}

/**
 * One night's run, under the write lock:
 *  1. the commit graph, with path filters (`--changed-paths`), so that
 *     reading the history of one file does not open every commit;
 *  2. loose objects into a pack, and small packs into larger ones, a
 *     piece at a time (`incremental-repack`).
 */
export async function runGitMaintenance(
  root: string,
  lock: Pick<WriteLock, "run">,
): Promise<void> {
  const git = (args: string[]) =>
    run("git", ["-C", root, "-c", "core.hooksPath=/dev/null", ...args], {
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
  await lock.run(async () => {
    await git(["commit-graph", "write", "--reachable", "--changed-paths", "--split", "--no-progress"]);
    // One task per call, in this order. Both in one call failed with the
    // git of the Docker image (Debian bookworm) on a repository without a
    // pack yet: «no pack files to index», incremental-repack refused, and
    // the whole night's run with it.
    await git(["maintenance", "run", "--task=loose-objects", "--quiet"]);
    // Nothing to put together while there is no pack file at all.
    const { stdout } = await git(["count-objects", "-v"]);
    if (Number(/^packs: (\d+)$/m.exec(String(stdout))?.[1] ?? "0") > 0) {
      await git(["maintenance", "run", "--task=incremental-repack", "--quiet"]);
    }
  });
}

/**
 * The nightly timer. A run missed while the server was down is not made up;
 * the next night does the same work. A failed run is logged, the next one
 * planned as usual.
 */
export function startGitMaintenance(
  root: string,
  lock: Pick<WriteLock, "run">,
  at: string,
  log: (line: string) => void = (l) => console.error(`[taflux] ${l}`),
  clock: () => Date = () => new Date(),
): { stop: () => void } {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const plan = (): void => {
    if (stopped) return;
    timer = setTimeout(() => {
      void runGitMaintenance(root, lock)
        .then(() => log("git maintenance done"))
        .catch((err) => log(`git maintenance failed: ${String(err)}`))
        .finally(plan);
    }, msUntil(at, clock()));
    timer.unref();
  };
  plan();
  return {
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
