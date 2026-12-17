import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Where the time of a tool call goes, stage by stage: one log line per call,
 * only for the tools named in TAFLUX_TIMING (comma-separated, or `all`).
 * Off by default; then `mark` costs one lookup and writes nothing.
 *
 * A stage is the time since the previous mark (or the start), named by the
 * mark that ends it. Code between two marks counts to the later one, so a
 * stage with an unexpected time names where to look next.
 *
 * Example line:
 *   [taflux] timing set_relation 1412 ms: lock 0 · authorize 31 · … · commit 640
 */

interface Run {
  start: number;
  last: number;
  stages: [string, number][];
}

const current = new AsyncLocalStorage<Run>();

function enabledFor(tool: string): boolean {
  const raw = process.env["TAFLUX_TIMING"]?.trim();
  if (!raw) return false;
  const names = raw.split(",").map((s) => s.trim());
  return names.includes("all") || names.includes(tool);
}

/** Runs `fn` as one timed call of `tool`, if TAFLUX_TIMING names it. */
export async function runTimed<T>(
  tool: string,
  fn: () => Promise<T>,
  log: (line: string) => void = (l) => console.error(`[taflux] ${l}`),
): Promise<T> {
  if (!enabledFor(tool)) return fn();
  const now = performance.now();
  const run: Run = { start: now, last: now, stages: [] };
  try {
    return await current.run(run, fn);
  } finally {
    const end = performance.now();
    if (end - run.last >= 1) run.stages.push(["rest", end - run.last]);
    const parts = run.stages.map(([n, ms]) => `${n} ${Math.round(ms)}`).join(" · ");
    log(`timing ${tool} ${Math.round(end - run.start)} ms: ${parts}`);
  }
}

/** Ends the stage `stage` of the timed call this code runs in, if any. */
export function mark(stage: string): void {
  const run = current.getStore();
  if (!run) return;
  const now = performance.now();
  run.stages.push([stage, now - run.last]);
  run.last = now;
}
